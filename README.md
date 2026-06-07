# Raven — Meeting to Action Items

Turn raw meeting transcripts into a polished **summary**, **key decisions**, **action items**, **risks**, and **open questions** — in seconds.

Raven works **out of the box with no API key** via a built-in rule-based extractor. Add an Anthropic or OpenAI key to unlock LLM-quality results. Zero dependencies. No `npm install`.

---

## Quickstart

```bash
# Clone and enter the project
git clone https://github.com/Alchemist-X/raven-meeting-to-action.git
cd raven-meeting-to-action

# Copy env template (optional — works without keys)
cp .env.example .env
# Edit .env and add ANTHROPIC_API_KEY or OPENAI_API_KEY if you have one

# Run on the sample transcript (no key needed)
node raven.js sample-meeting.txt

# JSON output
node raven.js sample-meeting.txt --json

# Write Markdown to a file
node raven.js sample-meeting.txt --md report.md

# Generate a shareable HTML report
node raven.js sample-meeting.txt --html report.html

# Filter to one assignee's items
node raven.js sample-meeting.txt --assignee Marcus

# Resolve relative dates from a specific reference date
node raven.js sample-meeting.txt --date 2026-06-05

# Pipe from stdin
cat notes.txt | node raven.js

# Force rule-based engine (offline, no key)
node raven.js sample-meeting.txt --engine rules

# Force LLM engine (falls back to rules if no key)
node raven.js sample-meeting.txt --engine llm

# Batch mode — pass multiple files or a directory
node raven.js transcripts/ --html reports/meeting.html
# Produces: reports/meeting-<filename>.html for each transcript
```

**Requires**: Node.js 18+ (uses built-in `fetch` and `fs`). No `npm install`. No `node_modules`.

---

## CLI Reference

| Flag | Description |
|------|-------------|
| `[file ...]` | One or more transcript files, or a directory of `.txt`/`.md` files (batch mode) |
| `--json` | Print structured JSON to stdout |
| `--md <file>` | Write Markdown report to file |
| `--html <file>` | Write standalone HTML report to file |
| `--assignee <Name>` | Filter output to a single owner (case-insensitive) |
| `--date <YYYY-MM-DD>` | Reference date for resolving relative dates (default: today) |
| `--engine auto\|llm\|rules` | Override extraction engine (default: `auto`) |

Flags `--html` and `--md` can be combined with `--json` (JSON goes to stdout; files are written independently).

---

## Environment Configuration

Create a `.env` file (or export variables in your shell):

```
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
```

Raven checks `ANTHROPIC_API_KEY` first, then falls back to `OPENAI_API_KEY`. If both fail, it falls back to the rule-based engine automatically.

---

## No-Key Rule-Based Fallback

If **no API key is set**, Raven uses its enhanced **rule-based extractor**:

- **Owner detection**: `@mentions`, `"Name will ..."`, `"Name to ..."` patterns, and speaker labels
- **Relative date resolution**: `"by next Friday"`, `"EOD Tuesday"`, `"in 2 weeks"` → resolved to real dates
- **Deduplication**: near-identical action items are merged (Jaccard word-overlap)
- **Confidence tagging**: `high` / `medium` / `low` per action item
- **Needs-clarification flags**: items with no owner or no due date are called out
- **Grouped by owner**: action items are presented in owner-grouped sections
- **Risks & blockers**: detected via `"blocking"`, `"not done"`, `"unexpected complexity"` etc.
- **Open questions**: detected via `"TBD"`, `"still unclear"`, `"need to decide"` etc.
- **Decisions**: deduplicated; extracted from `"decided"`, `"agreed"`, `"we'll go with"` etc.

---

## Output Formats

### Terminal (default)
Polished, colourised ANSI output with:
- Section headers with background colour
- Action items grouped by owner in tree-style cards
- Priority colour-coded badges: `[HIGH]` (red), `[MED]` (yellow), `[LOW]` (green)
- Due-date inline, or `(no due date — needs clarification)` for missing
- Dim styling for low-confidence items
- Automatic colour degradation when piped (no-TTY)

### JSON (`--json`)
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
    "Marcus": [{ ... }]
  }
}
```

### Markdown (`--md out.md`)
Action items are rendered in per-owner tables with priority icons, confidence column, and a "Needs Clarification" section for incomplete items.

### HTML (`--html out.html`)
A standalone, zero-CDN single-file report:
- Dark-theme modern design with clean typography
- Header with meeting title, date, item/decision counts
- Summary, Decisions, Risks & Blockers, Open Questions blocks
- Action items as responsive cards grouped by owner
- Priority pills (red/amber/green), due-date chips, low-confidence dimming
- "Needs Clarification" callout section
- Print-friendly `@media print` styles
- No external dependencies — fully self-contained

---

## Batch Mode

Pass a **directory** or **multiple files** to process each transcript independently:

```bash
node raven.js meeting1.txt meeting2.txt --html reports/out.html
# writes: reports/out-meeting1.html, reports/out-meeting2.html

node raven.js transcripts/ --md summaries/report.md
# writes: summaries/report-<filename>.md for each file
```

---

## Limitations

- **Rule-based path** can miss unusually phrased action items or produce false positives on descriptive sentences.
- **LLM path** requires a valid API key with available quota; costs apply per call.
- Transcript length is not chunked — very long meetings (>100k tokens) may hit model context limits on the LLM path.
- No persistent storage — results are written to stdout / files only.

---

## License

MIT © 2026 Alchemist-X
