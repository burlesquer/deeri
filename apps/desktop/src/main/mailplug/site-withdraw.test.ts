import { describe, expect, test } from 'vitest';
import { isRowOf } from './site-withdraw';

const full = { from: '2026-12-24', to: '2026-12-24', kind: 'full', form: '연차' } as const;

describe('isRowOf', () => {
  test('matches a one-day row by date, kind and type', () => {
    expect(isRowOf({ period: '26-12-24 (목) 1d (8h)', form: '연차' }, full)).toBe(true);
  });

  test('tells a half day from a full day on the same date', () => {
    const afternoon = { period: '26-12-24 (목) 오후 (4h)', form: '연차' };
    expect(isRowOf(afternoon, full)).toBe(false);
    expect(isRowOf(afternoon, { ...full, kind: 'pm' })).toBe(true);
    expect(isRowOf(afternoon, { ...full, kind: 'am' })).toBe(false);
    expect(isRowOf({ period: '26-12-24 (목) 오전 (4h)', form: '연차' }, { ...full, kind: 'am' })).toBe(true);
  });

  test('does not match another date or another type', () => {
    expect(isRowOf({ period: '26-12-25 (금) 1d (8h)', form: '연차' }, full)).toBe(false);
    expect(isRowOf({ period: '26-12-24 (목) 1d (8h)', form: '경조휴가' }, full)).toBe(false);
  });

  test('needs both ends of a longer leave to match', () => {
    const row = { period: '26-12-28 (월) ~ 26-12-30 (수) 3d (24h)', form: '연차' };
    expect(isRowOf(row, { ...full, from: '2026-12-28', to: '2026-12-30' })).toBe(true);
    expect(isRowOf(row, { ...full, from: '2026-12-28', to: '2026-12-29' })).toBe(false);
    expect(isRowOf(row, { ...full, from: '2026-12-28', to: '2026-12-28' })).toBe(false);
  });

  test('matches nothing when the row has no date', () => {
    expect(isRowOf({ period: '문서가 없습니다.', form: '' }, full)).toBe(false);
  });
});
