'use strict';

// ---------------------------------------------------------------------------
// LLM-backed extraction — uses Anthropic or OpenAI if a key is available
// ---------------------------------------------------------------------------

const ANTHROPIC_MODEL = 'claude-sonnet-4-5';
const OPENAI_MODEL = 'gpt-4o-mini';

const SYSTEM_PROMPT = `You are a meeting analyst. Extract structured information from the provided meeting transcript.
Respond with ONLY a valid JSON object — no markdown, no explanation, no code fences.

The JSON must follow this exact schema:
{
  "summary": "string — concise 2-3 sentence summary of the meeting",
  "decisions": ["string", ...],
  "actionItems": [
    {
      "owner": "string — person responsible, or 'Unassigned'",
      "task": "string — clear description of what needs to be done",
      "due": "string or null — due date if mentioned",
      "priority": "high | medium | low"
    }
  ]
}`;

const USER_PROMPT = (transcript) =>
  `Extract action items, decisions, and a summary from this meeting transcript:\n\n${transcript}`;

// Parse the JSON response from an LLM, stripping any accidental markdown fences
const parseJsonResponse = (raw) => {
  const cleaned = raw
    .replace(/^```(?:json)?/m, '')
    .replace(/```$/m, '')
    .trim();
  return JSON.parse(cleaned);
};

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
      max_tokens: 1024,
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

/**
 * Attempt LLM extraction. Throws if no key is available or the call fails.
 * Callers should catch and fall back to the rule-based extractor.
 *
 * @param {string} transcript
 * @returns {Promise<{summary: string, decisions: string[], actionItems: object[]}>}
 */
const extract = async (transcript) => {
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);

  if (!hasAnthropic && !hasOpenAI) {
    throw new Error('No LLM key available. Set ANTHROPIC_API_KEY or OPENAI_API_KEY.');
  }

  if (hasAnthropic) {
    try {
      return await callAnthropic(transcript);
    } catch (error) {
      if (hasOpenAI) {
        console.error(`[raven] Anthropic call failed (${error.message}), trying OpenAI…`);
        return await callOpenAI(transcript);
      }
      throw error;
    }
  }

  return await callOpenAI(transcript);
};

export { extract };
