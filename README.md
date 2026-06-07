# Raven — Meeting to Action Items

Turn raw meeting transcripts into structured **action items**, **key decisions**, and a concise **summary** — in seconds.

Raven works **out of the box with no API key** via a built-in rule-based extractor. Add an Anthropic or OpenAI key to unlock LLM-quality results.

---

## Quickstart

```bash
# Clone and enter the project
git clone https://github.com/Alchemist-X/raven-meeting-to-action.git
cd raven-meeting-to-action

# Copy env template (optional — tool works without keys)
cp .env.example .env
# edit .env and add ANTHROPIC_API_KEY or OPENAI_API_KEY if you have one

# Run on the sample transcript (no key needed)
node raven.js sample-meeting.txt

# JSON output
node raven.js sample-meeting.txt --json

# Pipe from stdin
cat sample-meeting.txt | node raven.js

# Force rule-based engine (offline, no key)
node raven.js sample-meeting.txt --engine rules

# Force LLM engine (prints clear message if no key, then falls back)
node raven.js sample-meeting.txt --engine llm

# Auto-selects LLM if key present, otherwise rules (default)
node raven.js sample-meeting.txt --engine auto
```

**Requires**: Node.js 18+ (uses built-in `fetch`). No `npm install`. No `node_modules`.

---

## Environment Configuration

Create a `.env` file (or export variables in your shell):

```
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
```

Raven checks `ANTHROPIC_API_KEY` first, then `OPENAI_API_KEY`.

---

## No-Key Fallback

If **neither key is set**, Raven automatically uses its **rule-based extractor**:

- Detects action items via imperative verbs, `TODO`, `AI:`, `@name` owner tags, modal phrases (`will`, `should`, `need to`, `follow up`)
- Extracts owners from `@mentions` or `Speaker:` prefixes
- Identifies due dates via date patterns (`by June 20th`, `end of this week`, etc.)
- Detects decisions via trigger phrases (`decided`, `agreed`, `we'll go with`, etc.)
- Produces a naive summary from the header and topic-introduction lines

The rule-based path **never crashes** on plain text and is suitable for structured meeting notes.

---

## Output Format

**Markdown (default)** — a table of action items with owner, task, due date, and priority, plus decisions and summary sections.

**JSON** (`--json` flag):
```json
{
  "engine": "rules",
  "summary": "...",
  "decisions": ["..."],
  "actionItems": [
    { "owner": "Marcus", "task": "...", "due": "June 20th", "priority": "high" }
  ]
}
```

---

## Limitations

- **Rule-based path** can miss action items phrased unusually or produce false positives on descriptive sentences.
- **LLM path** requires a valid API key with available quota; costs apply per call.
- Transcript length is not chunked — very long meetings (>100k tokens) may hit model context limits on the LLM path.
- No persistent storage — results are written to stdout only.

---

## License

MIT © 2026 Alchemist-X
