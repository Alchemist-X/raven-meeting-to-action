'use strict';

// ---------------------------------------------------------------------------
// Date resolver — converts relative and absolute date strings to ISO dates
// ---------------------------------------------------------------------------

const WEEKDAY_INDEX = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

const MONTH_INDEX = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7,
  sep: 8, oct: 9, nov: 10, dec: 11,
};

// Format a Date to "Month D, YYYY"
const formatDate = (d) => {
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

// Add days to a date, returning a new Date (immutable)
const addDays = (base, n) => new Date(base.getTime() + n * 86_400_000);

// Next occurrence of a weekday (0=Sun) relative to base
const nextWeekday = (base, targetDay, allowToday = false) => {
  const current = base.getDay();
  let diff = targetDay - current;
  if (diff < 0 || (!allowToday && diff === 0)) diff += 7;
  return addDays(base, diff);
};

// End-of-week = Friday of the current week (or next if today is Sat/Sun)
const endOfWeek = (base) => nextWeekday(base, 5, true);

// End-of-month
const endOfMonth = (base) => {
  const d = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  return d;
};

// End-of-quarter
const endOfQuarter = (base) => {
  const q = Math.floor(base.getMonth() / 3);
  const d = new Date(base.getFullYear(), (q + 1) * 3, 0);
  return d;
};

/**
 * Attempt to resolve a raw date string to a human-readable "Month D, YYYY" string.
 * Returns the resolved string, or the original raw string if it cannot be parsed.
 *
 * @param {string} raw      - The raw date text extracted from the transcript
 * @param {Date}   baseDate - The reference date (defaults to today)
 * @returns {string}
 */
const resolveDate = (raw, baseDate = new Date()) => {
  if (!raw) return null;

  const s = raw.trim().toLowerCase().replace(/^by\s+/i, '');

  // ── Already absolute dates ──────────────────────────────────────────────
  // "June 20th", "June 9th", "July 1st" etc.
  const absoluteMatch = s.match(
    /^(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/i,
  );
  if (absoluteMatch) {
    const month = MONTH_INDEX[absoluteMatch[1].toLowerCase()];
    const day = parseInt(absoluteMatch[2], 10);
    const year = absoluteMatch[3]
      ? parseInt(absoluteMatch[3], 10)
      : baseDate.getFullYear();
    const d = new Date(year, month, day);
    return formatDate(d);
  }

  // MM/DD or MM/DD/YYYY or MM-DD-YYYY
  const slashMatch = s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (slashMatch) {
    const month = parseInt(slashMatch[1], 10) - 1;
    const day = parseInt(slashMatch[2], 10);
    let year = slashMatch[3] ? parseInt(slashMatch[3], 10) : baseDate.getFullYear();
    if (year < 100) year += 2000;
    const d = new Date(year, month, day);
    return formatDate(d);
  }

  // ── Relative: today / tomorrow ─────────────────────────────────────────
  if (s === 'today' || s === 'eod' || s === 'end of day') return formatDate(baseDate);
  if (s === 'tomorrow') return formatDate(addDays(baseDate, 1));

  // ── EOD weekday: "eod tuesday", "end of day friday" ───────────────────
  const eodWeekday = s.match(
    /^(?:eod|end of day)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/,
  );
  if (eodWeekday) {
    const day = WEEKDAY_INDEX[eodWeekday[1]];
    return formatDate(nextWeekday(baseDate, day));
  }

  // ── "by next Friday" / "next Monday" ─────────────────────────────────
  const nextWeekdayMatch = s.match(
    /^(?:by\s+)?next\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/,
  );
  if (nextWeekdayMatch) {
    const day = WEEKDAY_INDEX[nextWeekdayMatch[1]];
    // "next X" always means the upcoming occurrence even if today is X
    const diff = ((day - baseDate.getDay()) + 7) % 7 || 7;
    return formatDate(addDays(baseDate, diff));
  }

  // ── "this Friday" ─────────────────────────────────────────────────────
  const thisWeekdayMatch = s.match(
    /^(?:by\s+)?this\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/,
  );
  if (thisWeekdayMatch) {
    const day = WEEKDAY_INDEX[thisWeekdayMatch[1]];
    return formatDate(nextWeekday(baseDate, day, true));
  }

  // ── Bare weekday: "Friday" ─────────────────────────────────────────────
  const bareWeekday = s.match(
    /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/,
  );
  if (bareWeekday) {
    const day = WEEKDAY_INDEX[bareWeekday[1]];
    return formatDate(nextWeekday(baseDate, day));
  }

  // ── "in N days/weeks/months" ──────────────────────────────────────────
  const inNMatch = s.match(/^in\s+(\d+)\s+(day|week|month)s?$/);
  if (inNMatch) {
    const n = parseInt(inNMatch[1], 10);
    const unit = inNMatch[2];
    if (unit === 'day') return formatDate(addDays(baseDate, n));
    if (unit === 'week') return formatDate(addDays(baseDate, n * 7));
    if (unit === 'month') {
      const d = new Date(baseDate.getFullYear(), baseDate.getMonth() + n, baseDate.getDate());
      return formatDate(d);
    }
  }

  // ── "next week" ──────────────────────────────────────────────────────
  if (s === 'next week') return formatDate(addDays(baseDate, 7));
  if (s === 'next month') {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, baseDate.getDate());
    return formatDate(d);
  }
  if (s === 'next quarter') return formatDate(endOfQuarter(baseDate));

  // ── "end of this week" / "end of week" ───────────────────────────────
  if (/^end of (?:this )?week$/.test(s) || s === 'eow') return formatDate(endOfWeek(baseDate));
  if (/^end of (?:this )?month$/.test(s) || s === 'eom') return formatDate(endOfMonth(baseDate));
  if (/^end of (?:this )?quarter$/.test(s)) return formatDate(endOfQuarter(baseDate));

  // ── "Friday June 9th" or "Friday, June 9th" ──────────────────────────
  const weekdayDateMatch = s.match(
    /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/i,
  );
  if (weekdayDateMatch) {
    const month = MONTH_INDEX[weekdayDateMatch[1].toLowerCase()];
    const day = parseInt(weekdayDateMatch[2], 10);
    const year = weekdayDateMatch[3]
      ? parseInt(weekdayDateMatch[3], 10)
      : baseDate.getFullYear();
    return formatDate(new Date(year, month, day));
  }

  // Could not resolve — return as-is but cleaned up
  return raw.replace(/^by\s+/i, '').trim();
};

export { resolveDate, formatDate };
