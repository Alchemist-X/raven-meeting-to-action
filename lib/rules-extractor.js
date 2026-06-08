'use strict';

// ---------------------------------------------------------------------------
// Rule-based extraction — no API key required
// Improved: better owner detection, resolved relative dates, deduplication,
// confidence tagging, open questions & risks, grouped-by-owner output.
// ---------------------------------------------------------------------------

import { resolveDate } from './date-resolver.js';

// ── Priority signal patterns ───────────────────────────────────────────────

const PRIORITY_HIGH_PATTERNS = [
  /urgent/i, /critical/i, /asap/i, /immediately/i, /hard deadline/i,
  /blocking/i, /blocked/i, /\bmust\b/i, /\bhigh priority\b/i,
  /\bP0\b/, /\bP1\b/,
];

const PRIORITY_LOW_PATTERNS = [
  /nice to have/i, /eventually/i, /someday/i, /if time/i, /low priority/i,
  /backlog/i, /someday/i,
];

// ── Action triggers ───────────────────────────────────────────────────────

// Explicit action-item markers (high signal, high confidence)
const EXPLICIT_TRIGGERS = [
  /\bTODO\b/i,
  /\baction item\b/i,
  /\bAI:/,
  /\bfollow[\s-]?up\b/i,
  /\bneed[s]? to\b/i,
  /\bwill\s+(?:need|have)\s+to\b/i,
  /\bcan you\b/i,
  /\bown that\b/i,
  /\btake that on\b/i,
  /\bplease\s+(?:send|write|create|update|set up|schedule|review|complete|fix)\b/i,
];

// Softer triggers — require reinforcement from an imperative verb or @mention
const SOFT_TRIGGERS = [
  /\bshould\b/,
  /\bwill\b/,
  /\bplease\b/i,
  /\bgoing to\b/i,
  /\bplan(?:ning)? to\b/i,
];

const IMPERATIVE_VERBS = [
  /\b(send|write|create|own|take|update|set up|schedule|review|complete|finish|deliver|prepare|share|implement|add|fix|resolve|check|reach out|follow up|get|make|run|build|test|deploy|coordinate|confirm|ensure|submit|draft|upload|clean up|refactor|migrate|integrate|move|document|publish|sync|connect|close|open|merge|release|investigate|own)\b/i,
];

// ── "Name will/to ..." owner detection ────────────────────────────────────
// e.g. "Marcus will set up the staging environment"
// e.g. "Dana to follow up with ..."
// IMPORTANT: ordering matters — addressee patterns (e.g. "Priya, can you …")
// must be tried before the speaker label is used as a fallback owner.
const ASSIGNMENT_PATTERNS = [
  // "@Name to <verb>" / "@Name, can you …" (mention is the addressee/owner)
  /^@([A-Za-z]+)\b/,
  // "Name, can you …" — the named person is being asked to own the task,
  // NOT the speaker. (e.g. "Priya, can you own the data migration?")
  /^([A-Z][a-z]+),\s+(?:can|could|would|will)\s+you\b/,
  // "Name will X"
  /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+will\b/,
  // "Name to X" (imperative assignment like "AI: Dana to ...")
  /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+to\s+[a-z]/,
  // "@Name, X" inline mention at start
  /@([A-Za-z]+),/,
];

// ── Decision triggers ─────────────────────────────────────────────────────

const DECISION_TRIGGERS = [
  /\bdecided\b/i, /\bagreed\b/i, /\bwe('ll| will) go with\b/i,
  /\bgoing with\b/i, /\bchose\b/i, /\bchosen\b/i,
  /\bnew home for\b/i, /\bconfirmed\b/i, /\bapproved\b/i,
  /\bwe've settled on\b/i, /\bwe settled on\b/i,
];

// ── Risk/question triggers ────────────────────────────────────────────────

const RISK_TRIGGERS = [
  /\brisk\b/i, /\bconcern\b/i, /\bwarning\b/i, /\bdanger\b/i,
  /\bblocker\b/i, /\bissue\b/i, /\bproblem\b/i, /\bbug\b/i,
  /\bnot done\b/i, /\bstill pending\b/i, /\boverdue\b/i,
  /\bunexpected complexity\b/i, /\bran into\b/i,
];

const QUESTION_TRIGGERS = [
  /\bopen question\b/i, /\bstill unclear\b/i, /\bnot sure\b/i,
  /\bneed to decide\b/i, /\bTBD\b/, /\bto be determined\b/i,
  /\bwhat should we\b/i, /\bshould we\b.*\?/, /\bdo we know\b/i,
];

// Skip purely transitional lines
const SKIP_PATTERNS = [
  /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*(alright|okay|great|perfect|noted|thanks|understood|no\?|talk soon|let's wrap|sounds good)\b/i,
  /^---+$/,
  /^\s*$/,
];

// Bare acknowledgments/acceptances that merely confirm a task already assigned
// elsewhere (e.g. "Priya: Sure, I'll take that on."). These add no new task and
// only duplicate a real action item, so they are not treated as actions.
const ACKNOWLEDGMENT_PATTERNS = [
  /^(?:[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*)?(?:sure|yes|yep|yeah|ok|okay|absolutely|of course|got it|will do|sounds good|happy to|on it)\b[^.]*\b(?:that|this|it)\b/i,
];

const isAcknowledgment = (line) =>
  ACKNOWLEDGMENT_PATTERNS.some((re) => re.test(line));

// ── Utilities ─────────────────────────────────────────────────────────────

const extractAtMentionOwner = (line) => {
  const m = line.match(/@([A-Za-z]+)/);
  return m ? m[1] : null;
};

const extractSpeakerOwner = (line) => {
  const m = line.match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?):\s/);
  return m ? m[1] : null;
};

const extractAssignmentOwner = (line) => {
  // Strip speaker prefix first
  const stripped = line.replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '');

  for (const pat of ASSIGNMENT_PATTERNS) {
    const m = stripped.match(pat);
    if (m) return m[1];
  }
  return null;
};

const hasImperativeVerb = (line) => IMPERATIVE_VERBS.some((re) => re.test(line));
const hasAtMention = (line) => /@[A-Za-z]+/.test(line);

// A line carries an explicit assignment when one of the owner-assignment
// patterns matches (e.g. "@Dana to review …", "Priya, can you own …",
// "Marcus will update …"). These are strong action signals on their own.
const hasAssignment = (line) => {
  const stripped = line.replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '');
  return ASSIGNMENT_PATTERNS.some((pat) => pat.test(stripped));
};

/**
 * Determine confidence: 'high' | 'medium' | 'low'
 * High  = explicit trigger (TODO, AI:, @mention + verb)
 * Low   = soft trigger with no reinforcement
 */
const detectConfidence = (line) => {
  if (EXPLICIT_TRIGGERS.some((re) => re.test(line))) return 'high';
  if (hasAtMention(line) && hasImperativeVerb(line)) return 'high';
  if (hasAssignment(line) && hasImperativeVerb(line)) return 'high';
  if (SOFT_TRIGGERS.some((re) => re.test(line)) && hasImperativeVerb(line)) return 'medium';
  return 'low';
};

const isActionLine = (line) => {
  if (SKIP_PATTERNS.some((re) => re.test(line))) return false;
  if (isAcknowledgment(line)) return false;
  if (EXPLICIT_TRIGGERS.some((re) => re.test(line))) return true;
  // Explicit owner assignment + an imperative verb is a strong action signal,
  // e.g. "@Dana to review the new design." (no soft trigger present).
  if (hasAssignment(line) && hasImperativeVerb(line)) return true;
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

// ── Date extraction ───────────────────────────────────────────────────────

// Capture the raw date string; resolveDate will interpret it
const DATE_REGEX =
  /\b(?:by\s+)?(?:eod|eow|eom|end of (?:this )?(?:day|week|month|quarter)|in\s+\d+\s+(?:day|week|month)s?|(?:next\s+)?(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|(?:next\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|today|tomorrow|next\s+week|next\s+month|next\s+quarter)\b/i;

const extractDueRaw = (line) => {
  const m = line.match(DATE_REGEX);
  return m ? m[0].replace(/^by\s+/i, '').trim() : null;
};

// ── Task cleaning ─────────────────────────────────────────────────────────

// Capitalise the first character of a task for readable output.
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const cleanTask = (line) => {
  const cleaned = line
    .replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '') // "Speaker: "
    .replace(/^[-*•]\s*/, '')                              // bullets
    .replace(/^(TODO|AI|action item)[:.]?\s*/i, '')        // prefix markers
    .replace(/@[A-Za-z]+\s*/g, '')                         // @tags
    // "Name, can you own X?" → "Own X" (drop the addressee + polite framing)
    .replace(/^[A-Z][a-z]+,\s+(?:can|could|would|will)\s+you\s+/i, '')
    // "Name will (need to) update X" → "Update X" (owner shown separately)
    .replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+will\s+(?:need\s+to\s+|have\s+to\s+)?/i, '')
    // Leading infinitive opener left over from "@Name to review …"
    .replace(/^to\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\?$/, ''); // a polite-request action reads better without "?"

  return capitalize(cleaned);
};

// ── Transcript pre-processing ─────────────────────────────────────────────

// A line that should START a fresh logical sentence (never be glued onto the
// previous one as a continuation): speaker labels, bullets, dividers, blank
// lines, @mentions, and "Name will/to …" assignment openers. Without these
// boundaries, adjacent action lines collapse into one polluted mega-item.
const startsNewLogicalLine = (line) => {
  const t = line.trim();
  if (t === '') return true;
  if (/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s/.test(line)) return true; // "Speaker: "
  if (/^[-*•]/.test(t)) return true;                                 // bullet
  if (/^---/.test(t)) return true;                                   // divider
  if (/^@[A-Za-z]+\b/.test(t)) return true;                          // "@Name …"
  if (/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+will\b/.test(t)) return true; // "Name will …"
  if (/^[A-Z][a-z]+,\s+(?:can|could|would|will)\s+you\b/.test(t)) return true; // "Name, can you …"
  return false;
};

const joinContinuationLines = (rawLines) =>
  rawLines.reduce((acc, line) => {
    if (!acc.length) return [line];
    const last = acc[acc.length - 1];
    if (!startsNewLogicalLine(line) && last.trim() !== '') {
      return [...acc.slice(0, -1), `${last} ${line.trim()}`];
    }
    return [...acc, line];
  }, []);

// ── Deduplication ─────────────────────────────────────────────────────────

// Simple similarity via normalized word overlap (Jaccard-like)
const tokenize = (str) =>
  str.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean);

const similarity = (a, b) => {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  const intersection = [...setA].filter((t) => setB.has(t)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
};

const deduplicateItems = (items) => {
  return items.reduce((acc, item) => {
    const isDuplicate = acc.some(
      (existing) =>
        existing.owner === item.owner && similarity(existing.task, item.task) > 0.6,
    );
    return isDuplicate ? acc : [...acc, item];
  }, []);
};

// ── Extraction ────────────────────────────────────────────────────────────

const extractActionItems = (sentences, baseDate) => {
  const raw = sentences.reduce((items, sentence) => {
    const trimmed = sentence.trim();
    if (!trimmed || trimmed.length < 15) return items;
    if (!isActionLine(trimmed)) return items;

    // Owner resolution: @mention > assignment pattern > speaker > unassigned
    const owner =
      extractAtMentionOwner(trimmed) ||
      extractAssignmentOwner(trimmed) ||
      extractSpeakerOwner(trimmed) ||
      'Unassigned';

    const task = cleanTask(trimmed);
    const dueRaw = extractDueRaw(trimmed);
    const due = dueRaw ? resolveDate(dueRaw, baseDate) : null;
    const priority = detectPriority(trimmed);
    const confidence = detectConfidence(trimmed);

    if (!task || task.length < 10) return items;

    return [...items, { owner, task, due, priority, confidence }];
  }, []);

  return deduplicateItems(raw);
};

const extractDecisions = (sentences) => {
  const raw = sentences.reduce((decisions, sentence) => {
    const trimmed = sentence.trim();
    if (!trimmed) return decisions;
    if (!DECISION_TRIGGERS.some((re) => re.test(trimmed))) return decisions;

    const decision = trimmed
      .replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '')
      .replace(/^[-*•]\s*/, '')
      .trim();

    return decision ? [...decisions, decision] : decisions;
  }, []);

  // Deduplicate decisions by high word overlap
  return raw.reduce((acc, d) => {
    const dup = acc.some((existing) => similarity(existing, d) > 0.7);
    return dup ? acc : [...acc, d];
  }, []);
};

// Benign/negated phrasings where a risk keyword appears but signals the
// OPPOSITE of a risk, e.g. "No problem, that works for me." or "no blockers".
const BENIGN_RISK_PATTERNS = [
  /\bno\s+problem\b/i,
  /\bnot\s+a\s+problem\b/i,
  /\bno\s+(?:issues?|concerns?|blockers?|risks?|bugs?|danger)\b/i,
  /\bwithout\s+(?:issue|incident|problems?)\b/i,
  /\bworks?\s+for\s+me\b/i,
  /\bproblem\s+solved\b/i,
];

const isBenignRisk = (line) => BENIGN_RISK_PATTERNS.some((re) => re.test(line));

const extractRisks = (sentences) => {
  return sentences.reduce((risks, sentence) => {
    const trimmed = sentence.trim();
    if (!trimmed) return risks;
    if (!RISK_TRIGGERS.some((re) => re.test(trimmed))) return risks;
    // Skip benign/negated phrasings ("No problem", "no blockers", …).
    if (isBenignRisk(trimmed)) return risks;
    // Skip if it's also an action item (already captured there)
    if (isActionLine(trimmed)) return risks;

    const risk = trimmed
      .replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '')
      .trim();
    return risk && risk.length > 15 ? [...risks, risk] : risks;
  }, []);
};

const extractOpenQuestions = (sentences) => {
  return sentences.reduce((qs, sentence) => {
    const trimmed = sentence.trim();
    if (!trimmed) return qs;
    if (!QUESTION_TRIGGERS.some((re) => re.test(trimmed))) return qs;

    const q = trimmed
      .replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '')
      .trim();
    return q && q.length > 10 ? [...qs, q] : qs;
  }, []);
};

// Concise, well-formed summary
const extractSummary = (lines, decisions) => {
  // Title line
  const titleLine = lines[0]?.trim() ?? '';
  const dateLine = lines.find((l) => /^date:/i.test(l))?.trim() ?? '';
  const attendeesLine = lines.find((l) => /^attendees:/i.test(l))?.trim() ?? '';

  const meta = [titleLine, dateLine, attendeesLine].filter(Boolean).join(' | ');

  // First agenda/goal sentence
  const topicPatterns = /\b(goal|plan|discuss|cover|agenda|topic|purpose|focus|today|main objective)\b/i;
  const topicSentence = lines
    .map((l) => l.replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?:\s*/, '').trim())
    .find((l) => topicPatterns.test(l) && l.length > 20) ?? '';

  // Summary of decisions count
  const decisionNote =
    decisions.length > 0
      ? `${decisions.length} key decision${decisions.length !== 1 ? 's' : ''} made.`
      : '';

  return [meta, topicSentence, decisionNote].filter(Boolean).join(' — ');
};

// ── Group by owner ────────────────────────────────────────────────────────

/**
 * Return a Map of owner -> actionItems[], sorted by priority then due date.
 */
const groupByOwner = (actionItems) => {
  const priorityOrder = { high: 0, medium: 1, low: 2 };

  const map = actionItems.reduce((acc, item) => {
    const key = item.owner;
    return { ...acc, [key]: [...(acc[key] ?? []), item] };
  }, {});

  // Sort each owner's items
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

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Run the rule-based extractor on raw transcript text.
 * Returns { summary, decisions, actionItems, risks, openQuestions, byOwner } — never throws.
 *
 * @param {string} text
 * @param {Date}   [baseDate] - Reference date for relative date resolution (default: now)
 */
const extract = (text, baseDate = new Date()) => {
  try {
    const rawLines = text.split('\n');

    // The first non-empty line is the meeting TITLE. It is consumed by the
    // summary/title only and MUST NOT feed the action/decision/risk extractors,
    // otherwise it pollutes the first action item (the title/continuation bug).
    const titleIdx = rawLines.findIndex((l) => l.trim() !== '');
    const bodyLines = titleIdx === -1 ? rawLines : rawLines.slice(titleIdx + 1);

    const sentences = joinContinuationLines(bodyLines);
    const decisions = extractDecisions(sentences);
    const actionItems = extractActionItems(sentences, baseDate);
    const risks = extractRisks(sentences);
    const openQuestions = extractOpenQuestions(sentences);
    const summary = extractSummary(rawLines, decisions);
    const byOwner = groupByOwner(actionItems);

    return { summary, decisions, actionItems, risks, openQuestions, byOwner };
  } catch (_err) {
    return {
      summary: '(Summary extraction failed)',
      decisions: [],
      actionItems: [],
      risks: [],
      openQuestions: [],
      byOwner: {},
    };
  }
};

export { extract };
