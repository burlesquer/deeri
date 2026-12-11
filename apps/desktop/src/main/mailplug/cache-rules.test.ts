import { describe, expect, test } from 'vitest';
import {
  canRetry,
  keepMonths,
  LIVE_TTL_MS,
  liveFresh,
  monthFresh,
  MONTHS_KEPT,
  RETRY_COOLDOWN_MS,
  SETTLED_TTL_MS,
  settledFresh,
} from './cache-rules';

const NOW = 1_800_000_000_000;

describe('freshness', () => {
  test('treats live data as fresh for ten minutes', () => {
    expect(liveFresh({ at: NOW - LIVE_TTL_MS + 1 }, NOW)).toBe(true);
    expect(liveFresh({ at: NOW - LIVE_TTL_MS }, NOW)).toBe(false);
  });

  test('treats settled data as fresh for a day', () => {
    expect(settledFresh({ at: NOW - SETTLED_TTL_MS + 1 }, NOW)).toBe(true);
    expect(settledFresh({ at: NOW - SETTLED_TTL_MS }, NOW)).toBe(false);
  });

  test('never calls missing data, or data stamped in the future, fresh', () => {
    expect(liveFresh(null, NOW)).toBe(false);
    expect(settledFresh(undefined, NOW)).toBe(false);
    expect(liveFresh({ at: NOW + 1 }, NOW)).toBe(false);
  });

  test('keeps past months for a day but this and coming months for ten minutes', () => {
    const hourOld = { at: NOW - 60 * 60_000 };
    expect(monthFresh(hourOld, '2026-11', '2026-12', NOW)).toBe(true);
    expect(monthFresh(hourOld, '2026-12', '2026-12', NOW)).toBe(false);
    expect(monthFresh(hourOld, '2027-01', '2026-12', NOW)).toBe(false);
  });
});

describe('canRetry', () => {
  test('waits out the cooldown after a failure', () => {
    expect(canRetry(null, NOW)).toBe(true);
    expect(canRetry(NOW - RETRY_COOLDOWN_MS + 1, NOW)).toBe(false);
    expect(canRetry(NOW - RETRY_COOLDOWN_MS, NOW)).toBe(true);
  });

  test('does not get stuck when the clock moved backwards', () => {
    expect(canRetry(NOW + 5_000, NOW)).toBe(true);
  });
});

describe('keepMonths', () => {
  test('adds a month without touching the original', () => {
    const months = { '2026-11': { at: 1 } };
    const next = keepMonths(months, '2026-12', { at: 2 });
    expect(next).toEqual({ '2026-11': { at: 1 }, '2026-12': { at: 2 } });
    expect(months).toEqual({ '2026-11': { at: 1 } });
  });

  test('drops the months fetched longest ago when there are too many', () => {
    const many = Object.fromEntries(Array.from({ length: MONTHS_KEPT }, (_, index) => [`m${index}`, { at: index + 10 }]));
    const next = keepMonths(many, 'new', { at: 1_000 });
    expect(Object.keys(next)).toHaveLength(MONTHS_KEPT);
    expect(next['new']).toEqual({ at: 1_000 });
    expect(next['m0']).toBeUndefined();
  });
});
