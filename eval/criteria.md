# Raven — Eval Criteria

Strict pass/fail eval for `raven-meeting-to-action`.

Run from repo root:

```bash
node eval/eval.mjs
```

The harness is zero-dependency (Node 23 global `fetch` / `child_process` / `node:test`).
It prints `PASS C<n>: ...` / `FAIL C<n>: <why>` per criterion, ends with
`RESULT: X/Y passed`, and exits `0` only if every non-skipped criterion passes,
else `1`. Spawned processes and temp files are always cleaned up.

## Fixture

`eval/fixtures/meeting.txt` — TITLE on the first line, plus KNOWN action items with
explicit owners, a benign line, and one decision:

- `Marcus will update the API docs by Friday.`  (owner: Marcus, task: API docs)
- `@Dana to review the new design.`             (owner: Dana, task: design review)
- `Sarah: Priya, can you own the data migration?` (owner: Priya, task: migration)
- `Marcus: No problem, that works for me.`       (benign — NOT a risk)
- `Sarah: We agreed to go with Postgres.`        (decision)

`eval/fixtures/title-continuation.txt` — title line immediately followed by action
lines (no blank separator), used to detect the title/continuation pollution bug.

All assertions run the **rule-based** engine (no API key) unless stated otherwise.

## Criteria

- **C1 — help**: `--help` and `-h` exit `0` and print usage text to **stdout**.
  (Known: currently missing — the tool treats `--help` as no input and errors.)

- **C2 — .env loaded**: The README tells users to put `ANTHROPIC_API_KEY` in a `.env`
  file, but nothing loads it (known bug). A fix must load a repo-root `.env`
  (`process.loadEnvFile()` or `--env-file`). The harness writes a temp repo-root
  `.env` with a bogus key, runs `raven --engine llm` on the fixture with the shell
  env cleared of both keys, and asserts the tool **ATTEMPTED** to use the key
  (auth/API failure then graceful fallback to rules) rather than printing
  "no API key set" / "no key found". The temp `.env` is removed afterward.
  Requires network (attempted key use produces a real 401). If the attempt cannot
  be observed because there is no network at all, the criterion is reported as a
  FAIL with that reason (it is not skipped) — the bug is that the key is never read.

- **C3 — CORRECTNESS owner attribution**: `node raven.js eval/fixtures/meeting.txt --json`
  must attribute Marcus → the API-docs action, Dana → the design-review action,
  Priya → the migration action. Owners must NOT all collapse onto one person.
  (Core trust bug.)

- **C4 — CORRECTNESS no dropped actions**: all THREE explicit-owner actions above
  appear in `actionItems` with the correct owner — none silently dropped.

- **C5 — CORRECTNESS no false risks / clean decisions**:
  `No problem, that works for me.` is NOT listed as a risk; `decisions` contains the
  Postgres decision and does NOT contain duplicates or a non-decision such as
  `Priya, can you own ...?`.

- **C6 — title/continuation bug**: the first action item's owner/task is NOT polluted
  by the title line (no owner like `<Title> Marcus`, no task containing the title
  text). Checked on both fixtures, including the title-adjacent layout.

- **C7 — outputs**: `--json` emits valid JSON; `--html <tmp>` writes a self-contained
  file (no CDN / external `http(s)://`, `src=`, `<link>` resource loads); `--md <path>`
  writes a file.

- **C8 — packaging**: `package.json` exists with a `bin` entry named `raven` whose
  target file has a `#!/usr/bin/env node` shebang (npx-able).

- **C9 — tests**: `node --test` runs ≥5 tests for the pure rules extractor (owner
  detection patterns, relative-date resolution, dedup, risk false-positive guard) and
  all pass.

## Expected initial state

Most criteria are expected to FAIL on the unmodified project (RED). The harness does
not modify project source; it only verifies behavior.
