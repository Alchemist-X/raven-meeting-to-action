<p align="center"><img src="assets/banner.svg" alt="Raven" width="100%"></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="License MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20.12-brightgreen?style=flat-square" alt="Node >=20.12">
  <img src="https://img.shields.io/badge/dependencies-zero-brightgreen?style=flat-square" alt="Zero dependencies">
  <img src="https://img.shields.io/badge/eval-passing-brightgreen?style=flat-square" alt="Eval passing">
  <img src="https://img.shields.io/badge/PRs-welcome-blueviolet?style=flat-square" alt="PRs Welcome">
</p>

# 🦅 Raven — Meeting to Action Items

**Turn raw meeting transcripts into a polished summary, key decisions, owned action items, risks, and open questions — in seconds.**

Paste in any transcript and Raven gives you a structured, shareable report as terminal output, JSON, Markdown, or a standalone HTML file. It works **completely offline with zero dependencies** via a smart rule-based extractor, and upgrades to LLM-quality results the moment you drop in an Anthropic or OpenAI key.

## ✨ Features

- **Zero-install run** — `npx raven-meeting-to-action notes.txt` and you're done
- **No dependencies** — pure Node.js 20+, nothing to `npm install`
- **Offline-first rule engine** — owner detection, relative date resolution, deduplication, confidence tagging, and false-positive guards, all without an API key
- **LLM upgrade path** — set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`; Raven cascades Anthropic → OpenAI and auto-falls-back to rules if an API call fails
- **Rich output formats** — colourised ANSI terminal, structured JSON, Markdown tables, and a self-contained dark-theme HTML report (zero CDN)
- **Batch mode** — point it at a directory and process every `.txt`/`.md` transcript in one shot
- **Assignee filtering** — `--assignee Marcus` shows only that person's action items
- **Priority & confidence badges** — `[HIGH]` / `[MED]` / `[LOW]` with dim styling for uncertain items
- **Needs-clarification callouts** — flags items missing an owner or a due date
- **Print-friendly HTML** — `@media print` styles built in

## 🎬 How it works

```mermaid
flowchart LR
    A([transcript .txt]) --> B[raven.js CLI]
    B --> C{API key set?}
    C -- yes --> D[LLM Extractor\nAnthropic / OpenAI]
    C -- no --> E[Rule-Based Extractor\noffline, zero-dep]
    D -- API fails --> E
    E --> F[Renderer]
    D --> F
    F --> G([Terminal ANSI])
    F --> H([JSON])
    F --> I([Markdown])
    F --> J([HTML report])
```

## 🚀 Quickstart

### Run instantly with npx (no clone needed)

```bash
npx raven-meeting-to-action notes.txt
npx raven-meeting-to-action notes.txt --html report.html
```

### Or clone and run locally

```bash
git clone https://github.com/Alchemist-X/raven-meeting-to-action.git
cd raven-meeting-to-action

# No npm install needed — zero dependencies

# Try it on the bundled sample
node raven.js sample-meeting.txt

# JSON output
node raven.js sample-meeting.txt --json

# Write a Markdown report
node raven.js sample-meeting.txt --md report.md

# Generate a shareable HTML report
node raven.js sample-meeting.txt --html report.html

# Filter to one person's items
node raven.js sample-meeting.txt --assignee Marcus

# Resolve relative dates from a reference date
node raven.js sample-meeting.txt --date 2026-06-08

# Pipe from stdin
cat notes.txt | node raven.js

# Force the offline rule engine (no key required)
node raven.js sample-meeting.txt --engine rules

# Batch — process every transcript in a directory
node raven.js transcripts/ --html reports/out.html
```

### Install globally

```bash
npm install -g raven-meeting-to-action
raven notes.txt
raven notes.txt --json
raven --help
```

**Requires**: Node.js **20.12+**. Uses built-in `fetch`, `fs`, and `process.loadEnvFile()` — no `npm install`, no `node_modules`.

## ⚙️ Configuration

Copy the example env file and add your key(s):

```bash
cp .env.example .env
```

```dotenv
# .env — loaded automatically at startup, no dotenv package needed

# Anthropic (tried first when both are set)
ANTHROPIC_API_KEY=sk-ant-...

# OpenAI-compatible endpoint (OpenAI, Kimi/Moonshot, local servers, etc.)
OPENAI_API_KEY=sk-...
```

Raven loads the repo-root `.env` automatically via Node's built-in `process.loadEnvFile()` — no extra flag, no extra package. Shell environment variables always win over `.env` values.

**Provider cascade:** `ANTHROPIC_API_KEY` is tried first; if the call fails (e.g. bad key → `401`), Raven prints the error and tries `OPENAI_API_KEY`. If both fail, or no key is set, it falls back to the offline rule-based engine automatically — it never hard-crashes.

| Variable | Default | Description |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Anthropic key; uses `claude-sonnet-4-5` |
| `OPENAI_API_KEY` | — | OpenAI-compatible key; uses `gpt-4o-mini` |

> **Tip:** You can also pass the env file directly via Node's native flag:
> `node --env-file=.env raven.js notes.txt --engine llm`

## CLI Reference

| Flag | Description |
|---|---|
| `[file …]` | One or more transcript files, or a directory of `.txt`/`.md` files |
| `--json` | Print structured JSON to stdout |
| `--md <file>` | Write Markdown report to a file |
| `--html <file>` | Write standalone HTML report to a file |
| `--assignee <Name>` | Filter output to a single owner (case-insensitive) |
| `--date <YYYY-MM-DD>` | Reference date for resolving relative dates (default: today) |
| `--engine auto\|llm\|rules` | Override extraction engine (default: `auto`) |
| `-h`, `--help` | Print usage and exit |

`--html` and `--md` can be combined with `--json` (JSON goes to stdout; files are written independently).

## JSON Schema

```json
{
  "engine": "rules",
  "title": "Q3 Product Planning Meeting",
  "summary": "...",
  "decisions": ["..."],
  "actionItems": [
    {
      "owner": "Marcus",
      "task": "Set up the staging environment for the QA team.",
      "due": "June 15, 2026",
      "priority": "medium",
      "confidence": "high"
    }
  ],
  "risks": ["..."],
  "openQuestions": [],
  "byOwner": {
    "Marcus": [{ "..." : "..." }]
  }
}
```

## 🧪 Tests & Eval

```bash
# Unit tests (Node's built-in test runner — no extra packages)
node --test
npm test

# Strict pass/fail eval covering owner attribution, .env loading, outputs, packaging, and more
node eval/eval.mjs
npm run eval
```

The eval prints `PASS C<n>` / `FAIL C<n>` per criterion, ends with `RESULT: X/Y passed`, and exits `0` only when every criterion passes. It never modifies project source. See [`eval/criteria.md`](eval/criteria.md) for the full list.

## 🗺️ Roadmap / Needs

Raven is a solid MVP. A few directions that would make it even more useful:

- **Chunking for long transcripts** — split transcripts that exceed model context limits before sending to the LLM path
- **Config file support** — a `raven.config.json` for persistent default flags (engine, date format, output directory)
- **More output formats** — CSV export for spreadsheet workflows; iCal/ics for importing action items as calendar events
- **Transcript pre-processing** — strip timestamps and speaker-label noise from Zoom/Meet/Teams exports before extraction
- **Watch mode** — `--watch` to reprocess a file whenever it changes (useful during live note-taking)

Contributions welcome — open an issue or PR!

## 📄 License

MIT © 2026 Alchemist-X

---

<p align="center">If Raven saves you time after a long meeting, consider giving it a ⭐ — it helps others find it too.</p>
