'use strict';

// ---------------------------------------------------------------------------
// Tests for the pure rule-based extractor (no API key, deterministic).
// Run with: node --test
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { extract } from '../lib/rules-extractor.js';

// Fixed reference date so relative-date resolution is deterministic.
const BASE = new Date('2026-06-08T12:00:00Z'); // a Monday

const findByTask = (items, needle) =>
  items.find((it) => it.task.toLowerCase().includes(needle.toLowerCase()));

// ── Owner detection ─────────────────────────────────────────────────────────

test('owner detection: "Name will …" attributes the named person', () => {
  const { actionItems } = extract(
    'Standup\nMarcus will update the API docs by Friday.',
    BASE,
  );
  const it = findByTask(actionItems, 'api doc');
  assert.ok(it, 'API-docs action should be present');
  assert.equal(it.owner, 'Marcus');
});

test('owner detection: "@Name to <verb>" is recognised and owned by the mention', () => {
  const { actionItems } = extract(
    'Standup\n@Dana to review the new design.',
    BASE,
  );
  const it = findByTask(actionItems, 'design');
  assert.ok(it, '@mention "to <verb>" should be detected as an action');
  assert.equal(it.owner, 'Dana');
});

test('owner detection: "Speaker: Name, can you …" owns the addressee, not the speaker', () => {
  const { actionItems } = extract(
    'Standup\nSarah: Priya, can you own the data migration?',
    BASE,
  );
  const it = findByTask(actionItems, 'migration');
  assert.ok(it, 'migration action should be present');
  assert.equal(it.owner, 'Priya', 'owner must be the addressee Priya, not speaker Sarah');
});

test('owner detection: three adjacent explicit owners stay distinct', () => {
  const { actionItems } = extract(
    [
      'Weekly Standup Notes',
      'Marcus will update the API docs by Friday.',
      '@Dana to review the new design.',
      'Priya will own the data migration.',
    ].join('\n'),
    BASE,
  );
  const owners = actionItems.map((i) => i.owner);
  assert.ok(owners.includes('Marcus'));
  assert.ok(owners.includes('Dana'));
  assert.ok(owners.includes('Priya'));
  assert.equal(new Set(owners).size >= 3, true, 'owners must not collapse onto one person');
});

// ── Title / continuation pollution ──────────────────────────────────────────

test('title line does not pollute the first action item', () => {
  const { actionItems } = extract(
    'Weekly Standup Notes\nMarcus will update the API docs by Friday.',
    BASE,
  );
  for (const it of actionItems) {
    assert.equal(
      it.task.toLowerCase().includes('weekly standup notes'),
      false,
      `task should not contain the title: "${it.task}"`,
    );
    assert.equal(it.owner.toLowerCase().includes('weekly'), false);
  }
});

test('adjacent action lines are not merged into one mega-item', () => {
  const { actionItems } = extract(
    [
      'Notes',
      'Marcus will update the API docs by Friday.',
      '@Dana to review the new design.',
    ].join('\n'),
    BASE,
  );
  assert.equal(actionItems.length >= 2, true, 'expected at least two distinct actions');
});

// ── Risk false-positive guard ───────────────────────────────────────────────

test('risk guard: "No problem, that works for me." is NOT a risk', () => {
  const { risks } = extract(
    'Standup\nMarcus: No problem, that works for me.',
    BASE,
  );
  assert.equal(
    risks.some((r) => /no problem|works for me/i.test(r)),
    false,
    'benign negated phrasing must not be flagged as a risk',
  );
});

test('risk guard: a genuine blocker IS captured as a risk', () => {
  const { risks } = extract(
    'Standup\nTom: We hit a blocker with the flaky CI pipeline this week.',
    BASE,
  );
  assert.equal(risks.length >= 1, true, 'a real blocker should be captured');
});

// ── Decisions ───────────────────────────────────────────────────────────────

test('decisions: an explicit agreement is captured, a question is not', () => {
  const { decisions } = extract(
    [
      'Standup',
      'Sarah: We agreed to go with Postgres.',
      'Sarah: Priya, can you own the data migration?',
    ].join('\n'),
    BASE,
  );
  assert.equal(decisions.some((d) => /postgres/i.test(d)), true, 'Postgres decision present');
  assert.equal(
    decisions.some((d) => /can you own/i.test(d)),
    false,
    'a question must not be listed as a decision',
  );
});

// ── Deduplication ───────────────────────────────────────────────────────────

test('dedup: near-identical action items for the same owner collapse', () => {
  const { actionItems } = extract(
    [
      'Notes',
      'Marcus will update the API docs by Friday.',
      'Marcus will update the API docs by Friday.',
    ].join('\n'),
    BASE,
  );
  const apiDocs = actionItems.filter((i) => /api doc/i.test(i.task));
  assert.equal(apiDocs.length, 1, 'duplicate action items should be de-duplicated');
});

// ── Robustness ──────────────────────────────────────────────────────────────

test('extract never throws and always returns the full shape', () => {
  const result = extract('', BASE);
  for (const key of ['summary', 'decisions', 'actionItems', 'risks', 'openQuestions', 'byOwner']) {
    assert.ok(key in result, `result must include "${key}"`);
  }
  assert.equal(Array.isArray(result.actionItems), true);
});
