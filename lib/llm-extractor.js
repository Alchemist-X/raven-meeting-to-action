'use strict';

// ---------------------------------------------------------------------------
// LLM-backed extraction — Anthropic → OpenAI cascade, strict JSON schema
// ---------------------------------------------------------------------------

const ANTHROPIC_MODEL = 'claude-sonnet-4-5';
const OPENAI_MODEL    = 'gpt-4o-mini';

const SYSTEM_PROMPT = `You are a meeting analyst AI. Extract structured information from the provided meeting transcript.
Respond with ONLY a valid JSON object — no markdown fences, no prose, no explanation.

Required schema (all fields mandatory):
{
  "summary": "string — concise 2-3 sentence summary of the meeting",
  "decisions": ["string", ...],
  "actionItems": [
    {
      "owner":      "string — person responsible, or 'Unassigned'",
      "task":       "string — clear, imperative description of what needs to be done",
      "due":        "string or null — resolved due date if mentioned (e.g. 'June 20, 2026'), null otherwise",
      "priority":   "high | medium | low",
      "confidence": "high | medium | low"
    }
  ],
  "risks":         ["string", ...],
  "openQuestions": ["string", ...]
}

Rules:
- actionItems must be de-duplicated — no near-identical items
- owner must be a proper name or 'Unassigned'; infer from @mentions and speaker labels
- confidence: high = explicit assignment; medium = inferred from context; low = uncertain
- risks: sentences about blockers, unexpected issues, or concerns
- openQuestions: unresolved TBDs or open decisions
- decisions: things explicitly decided or agreed upon (de-duplicated)`;

const USER_PROMPT = (transcript) =>
  `Extract action items, decisions, risks, open questions, and a summary from this meeting transcript:\n\n${transcript}`;

// Strip accidental markdown fences and parse
const parseJsonResponse = (raw) => {
  const cleaned = raw
    .replace(/^```(?:json)?[\r\n]*/m, '')
    .replace(/[\r\n]*```$/m, '')
    .trim();

  const parsed = JSON.parse(cleaned);

  // Validate and normalise to guarantee the contract
  return {
    summary:       String(parsed.summary ?? ''),
    decisions:     Array.isArray(parsed.decisions) ? parsed.decisions.map(String) : [],
    actionItems:   Array.isArray(parsed.actionItems)
      ? parsed.actionItems.map((item) => ({
          owner:      String(item.owner ?? 'Unassigned'),
          task:       String(item.task ?? ''),
          due:        item.due != null ? String(item.due) : null,
          priority:   ['high', 'medium', 'low'].includes(item.priority) ? item.priority : 'medium',
          confidence: ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'medium',
        }))
      : [],
    risks:         Array.isArray(parsed.risks) ? parsed.risks.map(String) : [],
    openQuestions: Array.isArray(parsed.openQuestions) ? parsed.openQuestions.map(String) : [],
  };
};

// Derive byOwner grouping (same logic as rules-extractor, kept local to avoid import)
const groupByOwner = (actionItems) => {
  const priorityOrder = { high: 0, medium: 1, low: 2 };

  const map = actionItems.reduce((acc, item) => {
    const key = item.owner;
    return { ...acc, [key]: [...(acc[key] ?? []), item] };
  }, {});

  return Object.fromEntries(
    Object.entries(map).map(([owner, items]) => [
      owner,
      [...items].sort((a, b) => {
        const pd = (priorityOrder[a.priority] ?? 1) - (priorityOrder[b.priority] ?? 1);
        if (pd !== 0) return pd;
        if (a.due && b.due) return a.due.localeCompare(b.due);
        if (a.due) return -1;
        if (b.due) return 1;
        return 0;
      }),
    ]),
  );
};

// ── Provider calls ────────────────────────────────────────────────────────

const callAnthropic = async (transcript) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not set');

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: USER_PROMPT(transcript) }],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`Anthropic API error ${response.status}: ${errorText}`);
  }

  const data = await response.json();
  const raw = data?.content?.[0]?.text;
  if (!raw) throw new Error('Anthropic response missing content text');

  return parseJsonResponse(raw);
};

const callOpenAI = async (transcript) => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY not set');

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: USER_PROMPT(transcript) },
      ],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`OpenAI API error ${response.status}: ${errorText}`);
  }

  const data = await response.json();
  const raw = data?.choices?.[0]?.message?.content;
  if (!raw) throw new Error('OpenAI response missing content');

  return parseJsonResponse(raw);
};

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Attempt LLM extraction: Anthropic → OpenAI cascade.
 * Throws if no key is available or all providers fail.
 * Result is normalised to the shared schema (includes byOwner).
 *
 * @param {string} transcript
 * @returns {Promise<{summary, decisions, actionItems, risks, openQuestions, byOwner}>}
 */
const extract = async (transcript) => {
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasOpenAI    = Boolean(process.env.OPENAI_API_KEY);

  if (!hasAnthropic && !hasOpenAI) {
    throw new Error('No LLM key available. Set ANTHROPIC_API_KEY or OPENAI_API_KEY.');
  }

  let parsed;

  if (hasAnthropic) {
    try {
      parsed = await callAnthropic(transcript);
    } catch (error) {
      if (hasOpenAI) {
        process.stderr.write(`[raven] Anthropic call failed (${error.message}), trying OpenAI…\n`);
        parsed = await callOpenAI(transcript);
      } else {
        throw error;
      }
    }
  } else {
    parsed = await callOpenAI(transcript);
  }

  return { ...parsed, byOwner: groupByOwner(parsed.actionItems) };
};

export { extract };
