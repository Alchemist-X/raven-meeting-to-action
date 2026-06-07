#!/usr/bin/env node
'use strict';

// ---------------------------------------------------------------------------
// Raven — meeting transcript → action items, decisions, summary
// Usage:
//   node raven.js [file] [--json] [--engine auto|llm|rules]
//   cat notes.txt | node raven.js [--json] [--engine auto|llm|rules]
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { extract as rulesExtract } from './lib/rules-extractor.js';
import { extract as llmExtract } from './lib/llm-extractor.js';
import { renderMarkdown, renderJson } from './lib/renderer.js';

// ── Argument parsing (no deps) ────────────────────────────────────────────

const parseArgs = (argv) => {
  const args = argv.slice(2);
  const flags = {
    json: args.includes('--json'),
    engine: 'auto',
    file: null,
  };

  const engineIdx = args.indexOf('--engine');
  if (engineIdx !== -1) {
    const engineValue = args[engineIdx + 1];
    const valid = ['auto', 'llm', 'rules'];
    if (!valid.includes(engineValue)) {
      throw new Error(`--engine must be one of: ${valid.join(', ')}`);
    }
    flags.engine = engineValue;
  }

  // First non-flag, non-value arg is the file path
  const positional = args.filter((a, i) => {
    if (a.startsWith('--')) return false;
    if (i > 0 && args[i - 1] === '--engine') return false;
    return true;
  });

  flags.file = positional[0] ?? null;
  return flags;
};

// ── Input reading ─────────────────────────────────────────────────────────

const readTranscript = async (file) => {
  if (file) {
    try {
      return readFileSync(file, 'utf8');
    } catch (error) {
      throw new Error(`Cannot read file "${file}": ${error.message}`);
    }
  }

  // stdin
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) throw new Error('No input provided. Pass a file path or pipe text via stdin.');
  return text;
};

// ── Extraction orchestration ──────────────────────────────────────────────

const runExtraction = async (transcript, engineFlag) => {
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
  const hasKey = hasAnthropic || hasOpenAI;

  if (engineFlag === 'llm') {
    if (!hasKey) {
      process.stderr.write(
        '[raven] --engine llm selected but no key found.\n' +
        '        Set ANTHROPIC_API_KEY or OPENAI_API_KEY and retry.\n' +
        '        Falling back to rule-based extraction.\n\n'
      );
      return { result: rulesExtract(transcript), engine: 'rules (fallback — no key)' };
    }
    try {
      const result = await llmExtract(transcript);
      const provider = hasAnthropic ? 'Anthropic' : 'OpenAI';
      return { result, engine: `llm (${provider})` };
    } catch (error) {
      process.stderr.write(`[raven] LLM call failed: ${error.message}\n        Falling back to rule-based extraction.\n\n`);
      return { result: rulesExtract(transcript), engine: 'rules (llm fallback)' };
    }
  }

  if (engineFlag === 'rules') {
    return { result: rulesExtract(transcript), engine: 'rules' };
  }

  // auto: try LLM, fall back to rules
  if (hasKey) {
    try {
      const result = await llmExtract(transcript);
      const provider = hasAnthropic ? 'Anthropic' : 'OpenAI';
      return { result, engine: `llm (${provider})` };
    } catch (error) {
      process.stderr.write(`[raven] LLM unavailable: ${error.message}\n        Using rule-based extraction.\n\n`);
    }
  }

  return { result: rulesExtract(transcript), engine: 'rules' };
};

// ── Main ──────────────────────────────────────────────────────────────────

const main = async () => {
  try {
    const flags = parseArgs(process.argv);
    const transcript = await readTranscript(flags.file);
    const { result, engine } = await runExtraction(transcript, flags.engine);

    if (flags.json) {
      process.stdout.write(renderJson({ engine, ...result }) + '\n');
    } else {
      process.stdout.write(renderMarkdown({ engine, ...result }));
    }
  } catch (error) {
    process.stderr.write(`[raven] Error: ${error.message}\n`);
    process.exit(1);
  }
};

main();
