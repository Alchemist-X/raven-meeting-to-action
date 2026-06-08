#!/usr/bin/env node
'use strict';

// ---------------------------------------------------------------------------
// Raven — meeting transcript → summary + decisions + action items
//
// Usage:
//   node raven.js [file...] [--json] [--html out.html] [--md out.md]
//                [--engine auto|llm|rules] [--assignee Name] [--date YYYY-MM-DD]
//   cat notes.txt | node raven.js [flags]
// ---------------------------------------------------------------------------

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, extname, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extract as rulesExtract } from './lib/rules-extractor.js';
import { extract as llmExtract }   from './lib/llm-extractor.js';
import { renderTerminal, renderMarkdown, renderJson, renderHtml } from './lib/renderer.js';

// ── Environment loading ─────────────────────────────────────────────────────
// Load a repo-root `.env` so users can keep their API key in a file (as the
// README documents) without exporting it into their shell. The shell env still
// wins — `loadEnvFile` only fills in keys that are not already set.

const __dirname = dirname(fileURLToPath(import.meta.url));

const loadDotEnv = () => {
  // Prefer the repo-root .env (next to this file); fall back to cwd.
  const candidates = [resolve(__dirname, '.env'), resolve(process.cwd(), '.env')];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      process.loadEnvFile(path);
    } catch (error) {
      // Never let a malformed .env crash the tool — just warn and continue.
      process.stderr.write(`[raven] Warning: could not load ${path}: ${error.message}\n`);
    }
    return; // only the first existing .env is loaded
  }
};

// ── Usage / help ────────────────────────────────────────────────────────────

const USAGE = `Usage: raven [file...] [options]

Turn meeting transcripts into a summary, decisions, and owned action items.

Input:
  file...                 One or more transcript files (.txt / .md) or directories.
                          With no file, raven reads the transcript from stdin.

Output formats (combine freely):
  --json                  Emit the analysis as JSON on stdout.
  --html <out.html>       Write a self-contained HTML report.
  --md <out.md>           Write a Markdown report.
  (default)               Colourised terminal report on stdout.

Engine:
  --engine <mode>         auto (default) | llm | rules
                          auto  — use the LLM if a key is set, else rules.
                          llm   — force the LLM (falls back to rules on failure).
                          rules — offline rule-based extractor (no API key).

Filtering & dates:
  --assignee <Name>       Only show action items owned by <Name>.
  --date <YYYY-MM-DD>     Reference date for resolving relative deadlines.

Other:
  -h, --help              Show this help and exit.

API key (for --engine llm / auto):
  Set ANTHROPIC_API_KEY or OPENAI_API_KEY in your shell, or put it in a
  repo-root .env file (see .env.example). The .env file is loaded automatically.

Examples:
  raven notes.txt
  raven notes.txt --json
  raven notes.txt --html report.html --md report.md
  cat notes.txt | raven --engine rules
  npx raven-meeting-to-action notes.txt
`;

const printUsage = () => {
  process.stdout.write(USAGE);
};

// ── Argument parsing ──────────────────────────────────────────────────────

const parseArgs = (argv) => {
  const args = argv.slice(2);

  const getFlag = (name) => {
    const idx = args.indexOf(name);
    return idx !== -1 ? args[idx + 1] ?? null : null;
  };

  const hasFlag = (name) => args.includes(name);

  const validEngines = ['auto', 'llm', 'rules'];
  const engine = getFlag('--engine') ?? 'auto';
  if (!validEngines.includes(engine)) {
    throw new Error(`--engine must be one of: ${validEngines.join(', ')}`);
  }

  // Collect --html and --md output paths
  const htmlOut = getFlag('--html') ?? null;
  const mdOut   = getFlag('--md')   ?? null;

  // --assignee filter
  const assignee = getFlag('--assignee') ?? null;

  // --date for relative date resolution (YYYY-MM-DD or any Date-parseable)
  const dateStr = getFlag('--date') ?? null;
  let baseDate = new Date();
  if (dateStr) {
    const parsed = new Date(dateStr);
    if (isNaN(parsed.getTime())) throw new Error(`--date "${dateStr}" is not a valid date`);
    baseDate = parsed;
  }

  // Positional: everything that is not a flag name or its value
  const flagsWithValues = new Set(['--engine', '--html', '--md', '--assignee', '--date']);
  const positional = args.filter((a, i) => {
    if (a.startsWith('--')) return false;
    if (i > 0 && flagsWithValues.has(args[i - 1])) return false;
    return true;
  });

  return {
    json:     hasFlag('--json'),
    htmlOut,
    mdOut,
    assignee,
    engine,
    baseDate,
    files:    positional,
  };
};

// ── Input reading ─────────────────────────────────────────────────────────

const readTranscript = async (file) => {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read file "${file}": ${error.message}`);
  }
};

const readStdin = async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) throw new Error('No input provided. Pass a file path or pipe text via stdin.');
  return text;
};

// Expand directories to .txt / .md files inside them
const resolveInputFiles = (files) => {
  return files.flatMap((f) => {
    const abs = resolve(f);
    try {
      const stat = statSync(abs);
      if (stat.isDirectory()) {
        return readdirSync(abs)
          .filter((name) => ['.txt', '.md'].includes(extname(name)))
          .map((name) => resolve(abs, name));
      }
    } catch (_) { /* file not found handled below */ }
    return [abs];
  });
};

// ── Extraction orchestration ──────────────────────────────────────────────

const runExtraction = async (transcript, engineFlag, baseDate) => {
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasOpenAI    = Boolean(process.env.OPENAI_API_KEY);
  const hasKey       = hasAnthropic || hasOpenAI;

  const rulesRun = () => {
    const result = rulesExtract(transcript, baseDate);
    return result;
  };

  if (engineFlag === 'llm') {
    if (!hasKey) {
      process.stderr.write(
        '[raven] --engine llm selected but no key found.\n' +
        '        Set ANTHROPIC_API_KEY or OPENAI_API_KEY and retry.\n' +
        '        Falling back to rule-based extraction.\n\n',
      );
      return { result: rulesRun(), engine: 'rules (fallback — no key)' };
    }
    try {
      const result = await llmExtract(transcript);
      const provider = hasAnthropic ? 'Anthropic' : 'OpenAI';
      return { result, engine: `llm (${provider})` };
    } catch (error) {
      process.stderr.write(`[raven] LLM call failed: ${error.message}\n        Falling back to rule-based extraction.\n\n`);
      return { result: rulesRun(), engine: 'rules (llm fallback)' };
    }
  }

  if (engineFlag === 'rules') {
    return { result: rulesRun(), engine: 'rules' };
  }

  // auto: try LLM first, fall back gracefully
  if (hasKey) {
    try {
      const result = await llmExtract(transcript);
      const provider = hasAnthropic ? 'Anthropic' : 'OpenAI';
      return { result, engine: `llm (${provider})` };
    } catch (error) {
      process.stderr.write(`[raven] LLM unavailable: ${error.message}\n        Using rule-based extraction.\n\n`);
    }
  }

  return { result: rulesRun(), engine: 'rules' };
};

// ── Assignee filter ───────────────────────────────────────────────────────

const applyAssigneeFilter = (result, assignee) => {
  if (!assignee) return result;

  const lower = assignee.toLowerCase();
  const filteredItems = result.actionItems.filter(
    (item) => item.owner.toLowerCase() === lower,
  );

  const filteredByOwner = Object.fromEntries(
    Object.entries(result.byOwner ?? {}).filter(
      ([owner]) => owner.toLowerCase() === lower,
    ),
  );

  return { ...result, actionItems: filteredItems, byOwner: filteredByOwner };
};

// ── Output helpers ────────────────────────────────────────────────────────

const writeFile = (path, content, label) => {
  try {
    writeFileSync(path, content, 'utf8');
    process.stderr.write(`[raven] ${label} written to ${path}\n`);
  } catch (error) {
    throw new Error(`Cannot write to "${path}": ${error.message}`);
  }
};

// Extract a meeting title from the first non-empty line of transcript
const extractTitle = (transcript) => {
  const first = transcript.split('\n').find((l) => l.trim());
  return first?.trim() || 'Meeting Analysis';
};

// ── Single-file processing ────────────────────────────────────────────────

const processOne = async (transcript, flags, label = null) => {
  const { result, engine } = await runExtraction(transcript, flags.engine, flags.baseDate);
  const filtered = applyAssigneeFilter(result, flags.assignee);
  const title = extractTitle(transcript);
  const payload = { engine, title, ...filtered };

  // ── Terminal / stdout output ─────────────────────────────────────────
  if (flags.json) {
    process.stdout.write(renderJson(payload) + '\n');
  } else if (!flags.htmlOut && !flags.mdOut) {
    // Default: colourised terminal output
    process.stdout.write(renderTerminal(payload));
  }

  // ── File outputs (always produced regardless of json/terminal flag) ──
  if (flags.htmlOut) {
    const outPath = label
      ? flags.htmlOut.replace(/\.html$/i, `-${label}.html`)
      : flags.htmlOut;
    writeFile(outPath, renderHtml(payload), 'HTML report');
  }

  if (flags.mdOut) {
    const outPath = label
      ? flags.mdOut.replace(/\.md$/i, `-${label}.md`)
      : flags.mdOut;
    writeFile(outPath, renderMarkdown(payload), 'Markdown report');
  }
};

// ── Main ──────────────────────────────────────────────────────────────────

const main = async () => {
  try {
    // Help is handled before anything else so it never blocks on stdin.
    const rawArgs = process.argv.slice(2);
    if (rawArgs.includes('--help') || rawArgs.includes('-h')) {
      printUsage();
      process.exit(0);
    }

    // Load .env before parsing so the engine selection sees any keys it provides.
    loadDotEnv();

    const flags = parseArgs(process.argv);

    if (flags.files.length === 0) {
      // stdin mode
      const transcript = await readStdin();
      await processOne(transcript, flags);
      return;
    }

    const resolved = resolveInputFiles(flags.files);

    if (resolved.length === 1) {
      const transcript = await readTranscript(resolved[0]);
      await processOne(transcript, flags);
    } else {
      // Batch mode — one report per file
      for (const filePath of resolved) {
        const label = basename(filePath, extname(filePath));
        process.stderr.write(`[raven] Processing: ${filePath}\n`);
        const transcript = await readTranscript(filePath);
        await processOne(transcript, flags, label);
      }
    }
  } catch (error) {
    process.stderr.write(`[raven] Error: ${error.message}\n`);
    process.exit(1);
  }
};

main();
