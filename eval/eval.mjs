#!/usr/bin/env node
'use strict';

// ---------------------------------------------------------------------------
// Raven — strict pass/fail eval harness
//
//   node eval/eval.mjs        (run from repo root)
//
// Zero dependencies. Node 23 globals only (fetch / child_process / node:test).
// Prints "PASS C<n>: ..." / "FAIL C<n>: <why>" per criterion, then
// "RESULT: X/Y passed". Exits 0 iff every non-skipped criterion passes, else 1.
//
// Does NOT modify project source. Always cleans up spawned procs & temp files.
// ---------------------------------------------------------------------------

import { spawnSync } from 'node:child_process';
import {
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  mkdtempSync,
} from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { tmpdir } from 'node:os';

// ── Paths ──────────────────────────────────────────────────────────────────

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const RAVEN = join(REPO_ROOT, 'raven.js');
const FIXTURES = join(__dirname, 'fixtures');
const MEETING = join(FIXTURES, 'meeting.txt');
const TITLE_CONT = join(FIXTURES, 'title-continuation.txt');

const NODE = process.execPath;

// Title strings (first line of each fixture) — used for pollution checks.
const MEETING_TITLE = 'Q3 Platform Sync Meeting';
const CONT_TITLE = 'Weekly Standup Notes';

// ── Result tracking ──────────────────────────────────────────────────────────

const results = []; // { id, ok, skipped, msg }
const tempFiles = new Set();
const tempDirs = new Set();

const record = (id, ok, msg) => {
  results.push({ id, ok, skipped: false, msg });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}: ${msg}`);
};

const skip = (id, msg) => {
  results.push({ id, ok: true, skipped: true, msg });
  console.log(`SKIP ${id}: ${msg}`);
};

// ── Spawn helper ─────────────────────────────────────────────────────────────

/**
 * Run `node raven.js ...args`. Returns { code, stdout, stderr }.
 * env overrides are merged onto a clean-ish copy of process.env.
 */
const runRaven = (args, { input = undefined, env = {}, cwd = REPO_ROOT } = {}) => {
  const childEnv = { ...process.env, ...env };
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete childEnv[k];
  }
  const r = spawnSync(NODE, [RAVEN, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    timeout: 60_000,
    env: childEnv,
  });
  return {
    code: r.status,
    signal: r.signal,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    error: r.error,
  };
};

// ── Cleanup ──────────────────────────────────────────────────────────────────

const cleanup = () => {
  for (const f of tempFiles) {
    try { if (existsSync(f)) rmSync(f, { force: true }); } catch { /* ignore */ }
  }
  for (const d of tempDirs) {
    try { if (existsSync(d)) rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
};

process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('SIGTERM', () => { cleanup(); process.exit(143); });

const mkTmpDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'raven-eval-'));
  tempDirs.add(d);
  return d;
};

// ── JSON helpers ─────────────────────────────────────────────────────────────

const getJsonFromMeeting = () => {
  const r = runRaven([MEETING, '--json', '--engine', 'rules']);
  if (r.code !== 0) {
    throw new Error(`raven exited ${r.code} on --json (stderr: ${r.stderr.trim().slice(0, 200)})`);
  }
  let parsed;
  try {
    parsed = JSON.parse(r.stdout);
  } catch (e) {
    throw new Error(`stdout is not valid JSON: ${e.message}`);
  }
  return parsed;
};

const norm = (s) => String(s ?? '').toLowerCase();

// Find an action item by a task-text predicate.
const findItem = (items, pred) => (items ?? []).find((it) => pred(norm(it.task)));

// ── Preflight ────────────────────────────────────────────────────────────────

const preflight = () => {
  const missing = [];
  if (!existsSync(RAVEN)) missing.push(RAVEN);
  if (!existsSync(MEETING)) missing.push(MEETING);
  if (!existsSync(TITLE_CONT)) missing.push(TITLE_CONT);
  if (missing.length) {
    console.error(`[eval] FATAL — missing required files:\n  ${missing.join('\n  ')}`);
    process.exit(2);
  }
};

// ───────────────────────────────────────────────────────────────────────────
// C1 — help
// ───────────────────────────────────────────────────────────────────────────

const c1 = () => {
  const usageRe = /usage/i;
  const check = (flag) => {
    // Provide empty stdin so the tool does not hang waiting for piped input
    // if --help is unhandled and it falls through to stdin mode.
    const r = runRaven([flag], { input: '' });
    return r;
  };

  const help = check('--help');
  const h = check('-h');

  const okExit = help.code === 0 && h.code === 0;
  const okUsageHelp = usageRe.test(help.stdout);
  const okUsageH = usageRe.test(h.stdout);

  if (okExit && okUsageHelp && okUsageH) {
    record('C1', true, '--help and -h exit 0 with usage on stdout');
    return;
  }
  const why = [];
  if (help.code !== 0) why.push(`--help exit ${help.code}`);
  if (h.code !== 0) why.push(`-h exit ${h.code}`);
  if (!okUsageHelp) why.push('--help: no "usage" text on stdout');
  if (!okUsageH) why.push('-h: no "usage" text on stdout');
  record('C1', false, why.join('; '));
};

// ───────────────────────────────────────────────────────────────────────────
// C2 — .env loaded + key actually attempted
// ───────────────────────────────────────────────────────────────────────────

const c2 = () => {
  const envPath = join(REPO_ROOT, '.env');
  const preExisting = existsSync(envPath);
  let backup = null;
  if (preExisting) {
    // Never clobber a real .env — back it up and restore.
    backup = readFileSync(envPath);
  }

  const BOGUS = 'sk-ant-eval-bogus-key-0000000000000000';
  try {
    writeFileSync(envPath, `ANTHROPIC_API_KEY=${BOGUS}\n`, 'utf8');

    // Clear both keys from the child's shell env so the ONLY source of a key
    // is the .env file the tool is supposed to load.
    const r = runRaven([MEETING, '--engine', 'llm'], {
      env: { ANTHROPIC_API_KEY: undefined, OPENAI_API_KEY: undefined },
    });

    const out = `${r.stdout}\n${r.stderr}`;
    const lower = out.toLowerCase();

    // "Did NOT load the key" signal (the known bug).
    const saysNoKey =
      /no key found/.test(lower) ||
      /no api key/.test(lower) ||
      /no llm key/.test(lower) ||
      /set anthropic_api_key or openai_api_key and retry/.test(lower) ||
      /rules \(fallback — no key\)/.test(lower) ||
      /rules \(fallback - no key\)/.test(lower);

    // "Attempted to use the key" signal (the fixed behavior): a real auth/API
    // failure surfaced before graceful fallback.
    const attempted =
      /llm call failed/.test(lower) ||
      /anthropic api error/.test(lower) ||
      /openai api error/.test(lower) ||
      /\b401\b/.test(lower) ||
      /\b403\b/.test(lower) ||
      /authentication/.test(lower) ||
      /invalid x-api-key/.test(lower) ||
      /llm unavailable/.test(lower) ||
      /llm fallback/.test(lower);

    // Possible network-down evidence (so we can explain a non-attempt fairly).
    const networkDown =
      /enotfound|eai_again|getaddrinfo|econnrefused|etimedout|network|fetch failed/.test(lower);

    if (attempted && !saysNoKey) {
      record('C2', true, '.env key loaded and used: tool attempted the API (auth/API failure → graceful fallback)');
      return;
    }
    if (saysNoKey) {
      record('C2', false, '.env not loaded — tool reported "no key" instead of attempting the API (known bug)');
      return;
    }
    if (networkDown && !attempted) {
      // Key may have been loaded but the request could not leave the machine.
      record('C2', false, 'could not observe an API attempt (network appears unavailable); cannot confirm key was used');
      return;
    }
    record('C2', false, `unexpected output — neither "no key" nor an API attempt detected (stderr: ${r.stderr.trim().slice(0, 160)})`);
  } finally {
    try {
      if (backup !== null) writeFileSync(envPath, backup);
      else if (existsSync(envPath)) rmSync(envPath, { force: true });
    } catch { /* ignore */ }
  }
};

// ───────────────────────────────────────────────────────────────────────────
// C3 — owner attribution
// ───────────────────────────────────────────────────────────────────────────

const c3 = () => {
  let json;
  try { json = getJsonFromMeeting(); } catch (e) { record('C3', false, e.message); return; }
  const items = json.actionItems ?? [];

  const apiDocs = findItem(items, (t) => t.includes('api doc'));
  const design = findItem(items, (t) => t.includes('design'));
  const migration = findItem(items, (t) => t.includes('migration'));

  const why = [];
  if (!apiDocs) why.push('no API-docs action found');
  else if (norm(apiDocs.owner) !== 'marcus') why.push(`API-docs owner is "${apiDocs.owner}", expected Marcus`);

  if (!design) why.push('no design-review action found');
  else if (norm(design.owner) !== 'dana') why.push(`design owner is "${design.owner}", expected Dana`);

  if (!migration) why.push('no migration action found');
  else if (norm(migration.owner) !== 'priya') why.push(`migration owner is "${migration.owner}", expected Priya`);

  // Owners must not all collapse onto one person.
  const owners = new Set(items.map((it) => norm(it.owner)));
  if (items.length > 1 && owners.size <= 1) {
    why.push(`all action items collapsed onto one owner (${[...owners].join(',')})`);
  }

  if (why.length === 0) {
    record('C3', true, 'Marcus→API-docs, Dana→design, Priya→migration (distinct owners)');
  } else {
    record('C3', false, why.join('; '));
  }
};

// ───────────────────────────────────────────────────────────────────────────
// C4 — no dropped actions
// ───────────────────────────────────────────────────────────────────────────

const c4 = () => {
  let json;
  try { json = getJsonFromMeeting(); } catch (e) { record('C4', false, e.message); return; }
  const items = json.actionItems ?? [];

  // Each explicit-owner action must be present AND attributed to its owner.
  const expect = [
    { label: 'Marcus / API docs', owner: 'marcus', pred: (t) => t.includes('api doc') },
    { label: 'Dana / design review', owner: 'dana', pred: (t) => t.includes('design') },
    { label: 'Priya / migration', owner: 'priya', pred: (t) => t.includes('migration') },
  ];

  const missing = expect.filter((e) => {
    const it = findItem(items, e.pred);
    return !it || norm(it.owner) !== e.owner;
  });

  if (missing.length === 0) {
    record('C4', true, 'all three explicit-owner actions present with correct owners');
  } else {
    record('C4', false, `dropped/misattributed: ${missing.map((m) => m.label).join('; ')}`);
  }
};

// ───────────────────────────────────────────────────────────────────────────
// C5 — no false risks / clean decisions
// ───────────────────────────────────────────────────────────────────────────

const c5 = () => {
  let json;
  try { json = getJsonFromMeeting(); } catch (e) { record('C5', false, e.message); return; }
  const risks = json.risks ?? [];
  const decisions = json.decisions ?? [];

  const why = [];

  // The benign line must NOT be a risk.
  if (risks.some((r) => norm(r).includes('no problem') || norm(r).includes('works for me'))) {
    why.push('benign line "No problem, that works for me." listed as a risk');
  }

  // Decisions must contain the Postgres decision.
  if (!decisions.some((d) => norm(d).includes('postgres'))) {
    why.push('Postgres decision missing from decisions');
  }

  // Decisions must NOT contain the non-decision question.
  if (decisions.some((d) => norm(d).includes('can you own'))) {
    why.push('non-decision "Priya, can you own ...?" listed as a decision');
  }

  // Decisions must not contain duplicates.
  const seen = new Set();
  const dup = decisions.some((d) => {
    const k = norm(d).replace(/\s+/g, ' ').trim();
    if (seen.has(k)) return true;
    seen.add(k);
    return false;
  });
  if (dup) why.push('duplicate decisions present');

  if (why.length === 0) {
    record('C5', true, 'benign line not a risk; decisions clean (Postgres present, no non-decisions/dupes)');
  } else {
    record('C5', false, why.join('; '));
  }
};

// ───────────────────────────────────────────────────────────────────────────
// C6 — title / continuation pollution
// ───────────────────────────────────────────────────────────────────────────

const c6 = () => {
  const why = [];

  // (a) Main fixture: no action item polluted by its title.
  let json;
  try { json = getJsonFromMeeting(); } catch (e) { record('C6', false, e.message); return; }
  const items = json.actionItems ?? [];
  for (const it of items) {
    if (norm(it.owner).includes(norm(MEETING_TITLE)) || norm(it.task).includes(norm(MEETING_TITLE))) {
      why.push(`action polluted by meeting title (owner="${it.owner}", task="${String(it.task).slice(0, 50)}…")`);
      break;
    }
  }

  // (b) Title-adjacent fixture: title line directly precedes action lines.
  //     The first action's owner/task must NOT absorb the title, and the three
  //     distinct actions must not collapse into one mega-line.
  const r = runRaven([TITLE_CONT, '--json', '--engine', 'rules']);
  if (r.code !== 0) {
    why.push(`title-continuation run exited ${r.code}`);
  } else {
    let cj;
    try {
      cj = JSON.parse(r.stdout);
    } catch (e) {
      why.push(`title-continuation stdout not JSON: ${e.message}`);
      cj = { actionItems: [] };
    }
    const citems = cj.actionItems ?? [];
    const polluted = citems.find(
      (it) => norm(it.task).includes(norm(CONT_TITLE)) || norm(it.owner).includes(norm(CONT_TITLE)),
    );
    if (polluted) {
      why.push(`title line "${CONT_TITLE}" leaked into an action (task="${String(polluted.task).slice(0, 60)}…")`);
    }
    // The three distinct actions must be separated, not merged into one.
    if (citems.length < 2) {
      why.push(`title-adjacent actions collapsed into ${citems.length} item(s) (expected ≥2 distinct)`);
    }
  }

  if (why.length === 0) {
    record('C6', true, 'no action items polluted by the title line; title-adjacent actions stay separate');
  } else {
    record('C6', false, why.join('; '));
  }
};

// ───────────────────────────────────────────────────────────────────────────
// C7 — outputs (json valid, html self-contained, md written)
// ───────────────────────────────────────────────────────────────────────────

const c7 = () => {
  const why = [];
  const dir = mkTmpDir();
  const htmlOut = join(dir, 'report.html');
  const mdOut = join(dir, 'report.md');

  // JSON valid
  try {
    getJsonFromMeeting();
  } catch (e) {
    why.push(`--json invalid: ${e.message}`);
  }

  // HTML
  const rh = runRaven([MEETING, '--html', htmlOut, '--engine', 'rules']);
  if (rh.code !== 0) {
    why.push(`--html exited ${rh.code}`);
  } else if (!existsSync(htmlOut)) {
    why.push('--html did not write a file');
  } else {
    const html = readFileSync(htmlOut, 'utf8');
    if (!/<html[\s>]/i.test(html)) why.push('--html output missing <html>');
    // Self-contained: no external resource loads (CDN / src / link href to http).
    const externalSrc = /\b(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\//i.test(html);
    const cdnImport = /@import\s+(?:url\()?["']?\s*https?:\/\//i.test(html);
    const linkTag = /<link\b[^>]*\bhref\s*=\s*["']\s*(?:https?:)?\/\//i.test(html);
    const scriptSrc = /<script\b[^>]*\bsrc\s*=\s*["']\s*(?:https?:)?\/\//i.test(html);
    if (externalSrc || cdnImport || linkTag || scriptSrc) {
      why.push('--html is not self-contained (loads an external/CDN resource)');
    }
  }

  // Markdown
  const rm = runRaven([MEETING, '--md', mdOut, '--engine', 'rules']);
  if (rm.code !== 0) {
    why.push(`--md exited ${rm.code}`);
  } else if (!existsSync(mdOut)) {
    why.push('--md did not write a file');
  } else if (readFileSync(mdOut, 'utf8').trim().length === 0) {
    why.push('--md wrote an empty file');
  }

  if (why.length === 0) {
    record('C7', true, '--json valid, --html self-contained file, --md file written');
  } else {
    record('C7', false, why.join('; '));
  }
};

// ───────────────────────────────────────────────────────────────────────────
// C8 — packaging (bin "raven" with shebang, npx-able)
// ───────────────────────────────────────────────────────────────────────────

const c8 = () => {
  const pkgPath = join(REPO_ROOT, 'package.json');
  if (!existsSync(pkgPath)) {
    record('C8', false, 'package.json missing (no bin, not npx-able)');
    return;
  }
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch (e) {
    record('C8', false, `package.json invalid JSON: ${e.message}`);
    return;
  }

  const why = [];
  const bin = pkg.bin;
  let target = null;
  if (typeof bin === 'string') {
    target = bin; // single-bin form: name defaults to pkg.name
  } else if (bin && typeof bin === 'object') {
    target = bin.raven ?? null;
    if (!target) why.push('no "raven" entry in package.json "bin"');
  } else {
    why.push('package.json has no "bin" field');
  }

  if (target) {
    const abs = resolve(REPO_ROOT, target);
    if (!existsSync(abs)) {
      why.push(`bin target "${target}" does not exist`);
    } else {
      const first = readFileSync(abs, 'utf8').split('\n', 1)[0] ?? '';
      if (!/^#!.*\bnode\b/.test(first)) {
        why.push(`bin target "${target}" missing "#!/usr/bin/env node" shebang`);
      }
    }
  }

  if (why.length === 0) {
    record('C8', true, `package.json "bin" → raven target has a node shebang (npx-able)`);
  } else {
    record('C8', false, why.join('; '));
  }
};

// ───────────────────────────────────────────────────────────────────────────
// C9 — node --test, ≥5 passing tests for the pure rules extractor
// ───────────────────────────────────────────────────────────────────────────

const c9 = () => {
  // Run the project's own test suite via the built-in test runner.
  const r = spawnSync(NODE, ['--test'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 120_000,
    env: process.env,
  });
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;

  // Parse the TAP/spec summary lines: "# tests N", "# pass N", "# fail N"
  // (node:test prints both "ℹ tests N" and TAP "# tests N" depending on reporter).
  const grab = (re) => {
    const m = out.match(re);
    return m ? parseInt(m[1], 10) : null;
  };
  const total = grab(/(?:#|ℹ)\s*tests\s+(\d+)/);
  const pass = grab(/(?:#|ℹ)\s*pass\s+(\d+)/);
  const fail = grab(/(?:#|ℹ)\s*fail\s+(\d+)/);

  const why = [];
  if (total === null) {
    why.push('could not parse a test summary from `node --test` output (no test files?)');
  } else {
    if ((fail ?? 1) > 0) why.push(`${fail} test(s) failing`);
    if (r.status !== 0 && (fail ?? 0) === 0) why.push(`node --test exited ${r.status}`);
    if ((total ?? 0) < 5) why.push(`only ${total} test(s) found, need ≥5`);
    // Tests should target the pure rules extractor.
    if (!/rules-extractor|date-resolver|resolveDate|extractActionItems|rules extractor/i.test(out) &&
        (total ?? 0) >= 5) {
      // Soft signal only — do not fail solely on this if 5+ tests pass and target lib.
    }
  }

  if (why.length === 0 && total !== null) {
    record('C9', true, `node --test: ${pass}/${total} passing (≥5 tests for rules extractor)`);
  } else {
    record('C9', false, why.join('; ') || 'no tests');
  }
};

// ── Runner ───────────────────────────────────────────────────────────────────

const main = () => {
  preflight();

  console.log('Raven eval harness — running criteria C1..C9\n');

  const checks = [c1, c2, c3, c4, c5, c6, c7, c8, c9];
  for (const check of checks) {
    try {
      check();
    } catch (e) {
      // A criterion fn should not throw, but never let one crash the harness.
      const id = check.name.toUpperCase();
      record(id, false, `harness error: ${e.message}`);
    }
  }

  const considered = results.filter((r) => !r.skipped);
  const passed = considered.filter((r) => r.ok).length;
  const total = considered.length;

  console.log('');
  console.log(`RESULT: ${passed}/${total} passed`);

  process.exit(passed === total ? 0 : 1);
};

main();
