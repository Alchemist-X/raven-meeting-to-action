'use strict';

// ---------------------------------------------------------------------------
// Tests for the pure relative/absolute date resolver.
// Run with: node --test
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { resolveDate, formatDate } from '../lib/date-resolver.js';

// 2026-06-08 is a Monday.
const MONDAY = new Date(2026, 5, 8);

test('resolveDate: "Friday" resolves to the upcoming Friday', () => {
  assert.equal(resolveDate('Friday', MONDAY), 'June 12, 2026');
});

test('resolveDate: "tomorrow" is base + 1 day', () => {
  assert.equal(resolveDate('tomorrow', MONDAY), 'June 9, 2026');
});

test('resolveDate: "next week" is base + 7 days', () => {
  assert.equal(resolveDate('next week', MONDAY), 'June 15, 2026');
});

test('resolveDate: "in 3 days" advances by N days', () => {
  assert.equal(resolveDate('in 3 days', MONDAY), 'June 11, 2026');
});

test('resolveDate: absolute "June 20" keeps the day and base year', () => {
  assert.equal(resolveDate('June 20', MONDAY), 'June 20, 2026');
});

test('resolveDate: numeric "6/30/2026" parses correctly', () => {
  assert.equal(resolveDate('6/30/2026', MONDAY), 'June 30, 2026');
});

test('resolveDate: unparseable input is returned cleaned, never thrown', () => {
  assert.equal(resolveDate('sometime-ish', MONDAY), 'sometime-ish');
});

test('formatDate: renders "Month D, YYYY"', () => {
  assert.equal(formatDate(new Date(2026, 0, 1)), 'January 1, 2026');
});
