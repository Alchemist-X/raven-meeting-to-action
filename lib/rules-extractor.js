'use strict';

// ---------------------------------------------------------------------------
// Rule-based extraction — no API key required
// ---------------------------------------------------------------------------

const PRIORITY_HIGH_PATTERNS = [
  /urgent/i, /critical/i, /asap/i, /immediately/i, /hard deadline/i,
  /blocking/i, /blocked/i, /\bmust\b/i,
];

const PRIORITY_LOW_PATTERNS = [
  /nice to have/i, /eventually/i, /someday/i, /if time/i, /low priority/i,
];

// Explicit action-item markers (high signal)
const EXPLICIT_ACTION_TRIGGERS = [
  /\bTODO\b/i,
  /\baction item\b/i,
  /\bAI:/,          // "AI: Dana to follow up..."
  /\bfollow[\s-]?up\b/i,
  /\bneed[s]? to\b/i,
  /\bcan you\b/i,
  /\bown that\b/i,
  /\btake that on\b/i,
];

// Softer triggers — only count if paired with an imperative verb or @mention
const SOFT_TRIGGERS = [
  /\bshould\b/,
  /\bwill\b/,
  /\bplease\b/i,
];

const IMPERATIVE_VERBS = [
  /\b(send|write|create|update|set up|schedule|review|complete|finish|deliver|prepare|share|implement|add|fix|resolve|check|reach out|follow up|get|make|run|build|test|deploy|coordinate|confirm|ensure|submit|draft|upload|clean up|refactor|migrate|integrate)\b/i,
];

const DATE_REGEX =
  /\b(?:by\s+)?(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|(?:end of\s+)?(?:next\s+)?(?:week|month|quarter)|today|tomorrow|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i;

const DECISION_TRIGGERS = [
  /\bdecided\b/i,
  /\bagreed\b/i,
  /\bwe('ll| will) go with\b/i,
  /\bgoing with\b/i,
  /\bchose\b/i,
  /\bchosen\b/i,
  /\bnew home for\b/i,
  /\bconfirmed\b/i,
  /\bapproved\b/i,
];

// Lines that are purely contextual / transitional — skip as action items
const SKIP_PATTERNS = [
  /^[A-Z][a-z]+:\s*(alright|okay|great|perfect|noted|thanks|understood|no\?)\b/i,
  /^---+$/,
  /^\s*$/,
];

// ── Utilities ─────────────────────────────────────────────────────────────

// Extract "@name" style owner tags
const extractOwnerTag = (line) => {
  const match = line.match(/@([A-Za-z]+)/);
  return match ? match[1] : null;
};

// Extract "Speaker: ..." speaker prefix as owner
const extractSpeakerOwner = (line) => {
  const match = line.match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?):\s/);
  return match ? match[1] : null;
};

const hasImperativeVerb = (line) => IMPERATIVE_VERBS.some((re) => re.test(line));
const hasAtMention = (line) => /@[A-Za-z]+/.test(line);

const isActionLine = (line) => {
  if (SKIP_PATTERNS.some((re) => re.test(line))) return false;
  if (EXPLICIT_ACTION_TRIGGERS.some((re) => re.test(line))) return true;
  // Soft triggers only count when reinforced by a verb or @mention
  if (SOFT_TRIGGERS.some((re) => re.test(line))) {
    return hasImperativeVerb(line) || hasAtMention(line);
  }
  return false;
};

const detectPriority = (line) => {
  if (PRIORITY_HIGH_PATTERNS.some((re) => re.test(line))) return 'high';
  if (PRIORITY_LOW_PATTERNS.some((re) => re.test(line))) return 'low';
  return 'medium';
};

const extractDue = (line) => {
  const match = line.match(DATE_REGEX);
  if (!match) return null;
  return match[0].replace(/^by\s+/i, '').trim();
};

// Clean up a raw sentence into a readable task description
const cleanTask = (line) => {
  return line
    .replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '') // remove "Speaker: "
    .replace(/^[-*•]\s*/, '')                              // remove bullet
    .replace(/^(TODO|AI|action item)[:.]?\s*/i, '')        // remove prefix markers
    .replace(/@[A-Za-z]+\s*/g, '')                         // remove @tags
    .trim();
};

// ── Transcript pre-processing ─────────────────────────────────────────────
// Join continuation lines (lines that don't start with "Speaker:" or a bullet/marker)
// into their preceding speaker block to form full sentences.

const joinContinuationLines = (rawLines) => {
  const isSpeakerOrMarker = (line) =>
    /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s/.test(line) ||
    /^[-*•]/.test(line) ||
    /^---/.test(line) ||
    line.trim() === '';

  return rawLines.reduce((acc, line) => {
    if (!acc.length) return [line];
    const last = acc[acc.length - 1];
    if (!isSpeakerOrMarker(line) && last.trim() !== '') {
      // Append continuation to previous line
      return [...acc.slice(0, -1), `${last} ${line.trim()}`];
    }
    return [...acc, line];
  }, []);
};

// ── Extraction ────────────────────────────────────────────────────────────

const extractActionItems = (sentences) => {
  return sentences.reduce((items, sentence) => {
    const trimmed = sentence.trim();
    if (!trimmed || trimmed.length < 15) return items;
    if (!isActionLine(trimmed)) return items;

    const owner = extractOwnerTag(trimmed) || extractSpeakerOwner(trimmed) || 'Unassigned';
    const task = cleanTask(trimmed);
    const due = extractDue(trimmed);
    const priority = detectPriority(trimmed);

    if (!task || task.length < 10) return items;

    return [...items, { owner, task, due, priority }];
  }, []);
};

const extractDecisions = (sentences) => {
  return sentences.reduce((decisions, sentence) => {
    const trimmed = sentence.trim();
    if (!trimmed) return decisions;
    if (DECISION_TRIGGERS.some((re) => re.test(trimmed))) {
      const decision = trimmed
        .replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '')
        .replace(/^[-*•]\s*/, '')
        .trim();
      return decision ? [...decisions, decision] : decisions;
    }
    return decisions;
  }, []);
};

// Naive summary: header block + first goal/agenda sentence
const extractSummary = (lines) => {
  const headerLines = lines.slice(0, 4).filter((l) => l.trim()).join(' | ');

  const topicPatterns = /\b(goal|plan|discuss|cover|agenda|topic|purpose|focus|today)\b/i;
  const topicSentences = lines
    .filter((l) => topicPatterns.test(l))
    .slice(0, 2)
    .map((l) => l.replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '').trim());

  return [headerLines, ...topicSentences].filter(Boolean).join(' — ');
};

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Run the rule-based extractor on raw transcript text.
 * Returns { summary, decisions, actionItems } — never throws.
 */
const extract = (text) => {
  try {
    const rawLines = text.split('\n');
    const sentences = joinContinuationLines(rawLines);
    const actionItems = extractActionItems(sentences);
    const decisions = extractDecisions(sentences);
    const summary = extractSummary(rawLines);
    return { summary, decisions, actionItems };
  } catch (error) {
    return {
      summary: '(Summary extraction failed)',
      decisions: [],
      actionItems: [],
    };
  }
};

export { extract };
