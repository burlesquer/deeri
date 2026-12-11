import { describe, expect, it } from 'vitest';
import {
  canGoNextMonth,
  canGoPrevMonth,
  clampDate,
  clampMonth,
  defaultPeriod,
  dottedDate,
  firstDayOf,
  isRealDate,
  kstDate,
  kstDateTime,
  kstToday,
  minDate,
  minMonth,
  monthLabel,
  monthNumber,
  monthOf,
  normalizePeriod,
  PERIOD_INVALID_MESSAGE,
  shiftMonth,
  shortDate,
} from './dates';

const TODAY = '2026-12-09';

describe('kstToday', () => {
  it('uses the Korean date, not the UTC date, late in the UTC evening', () => {
    // 2026-12-08 15:00 UTC = 2026-12-09 00:00 KST
    expect(kstToday(new Date('2026-12-08T15:00:00Z'))).toBe('2026-12-09');
    expect(kstToday(new Date('2026-12-08T14:59:59Z'))).toBe('2026-12-08');
  });

  it('rolls over the year in Korean time', () => {
    expect(kstToday(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
  });
});

describe('isRealDate', () => {
  it('accepts calendar dates and rejects impossible ones', () => {
    expect(isRealDate('2026-12-09')).toBe(true);
    expect(isRealDate('2024-02-29')).toBe(true);
    expect(isRealDate('2026-02-29')).toBe(false);
    expect(isRealDate('2026-13-01')).toBe(false);
    expect(isRealDate('')).toBe(false);
    expect(isRealDate('2026-12-9')).toBe(false);
  });
});

describe('query range', () => {
  it('starts on January 1 of last year', () => {
    expect(minDate(TODAY)).toBe('2025-01-01');
    expect(minMonth(TODAY)).toBe('2025-01');
    expect(minDate('2027-01-01')).toBe('2026-01-01');
  });

  it('defaults to the first of this month through today', () => {
    expect(defaultPeriod(TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-09' });
    expect(defaultPeriod('2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    expect(monthOf(TODAY)).toBe('2026-12');
    expect(firstDayOf('2026-02')).toBe('2026-02-01');
  });

  it('clamps a date into the range', () => {
    expect(clampDate('2027-01-01', TODAY)).toBe(TODAY);
    expect(clampDate('2026-12-10', TODAY)).toBe(TODAY);
    expect(clampDate('2024-12-31', TODAY)).toBe('2025-01-01');
    expect(clampDate('2026-06-15', TODAY)).toBe('2026-06-15');
  });
});

describe('normalizePeriod', () => {
  it('keeps a period that is already inside the range', () => {
    expect(normalizePeriod({ from: '2026-11-01', to: '2026-11-30' }, TODAY)).toEqual({
      ok: true,
      period: { from: '2026-11-01', to: '2026-11-30' },
    });
  });

  it('pulls a future end back to today and an old start up to the earliest day', () => {
    expect(normalizePeriod({ from: '2020-01-01', to: '2030-01-01' }, TODAY)).toEqual({
      ok: true,
      period: { from: '2025-01-01', to: TODAY },
    });
  });

  it('puts a reversed period in order', () => {
    expect(normalizePeriod({ from: '2026-12-05', to: '2026-12-01' }, TODAY)).toEqual({
      ok: true,
      period: { from: '2026-12-01', to: '2026-12-05' },
    });
  });

  it('allows a single day', () => {
    expect(normalizePeriod({ from: TODAY, to: TODAY }, TODAY)).toEqual({ ok: true, period: { from: TODAY, to: TODAY } });
  });

  it('refuses an empty or impossible date', () => {
    expect(normalizePeriod({ from: '', to: TODAY }, TODAY)).toEqual({ ok: false, message: PERIOD_INVALID_MESSAGE });
    expect(normalizePeriod({ from: '2026-02-30', to: TODAY }, TODAY)).toEqual({ ok: false, message: PERIOD_INVALID_MESSAGE });
  });
});

describe('months', () => {
  it('shifts across year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-06', -18)).toBe('2024-12');
    expect(shiftMonth('2026-06', 0)).toBe('2026-06');
  });

  it('bounds navigation to January of last year through this month', () => {
    expect(canGoPrevMonth('2025-02', TODAY)).toBe(true);
    expect(canGoPrevMonth('2025-01', TODAY)).toBe(false);
    expect(canGoNextMonth('2026-11', TODAY)).toBe(true);
    expect(canGoNextMonth('2026-12', TODAY)).toBe(false);
  });

  it('clamps a month into the range', () => {
    expect(clampMonth('2024-06', TODAY)).toBe('2025-01');
    expect(clampMonth('2027-03', TODAY)).toBe('2026-12');
    expect(clampMonth('2026-03', TODAY)).toBe('2026-03');
  });

  it('labels months and dates', () => {
    expect(monthLabel('2026-03')).toBe('2026년 3월');
    expect(monthNumber('2026-12')).toBe(12);
    expect(shortDate('2026-03-07')).toBe('03.07');
    expect(dottedDate('2026-03-07')).toBe('2026.03.07');
  });
});

describe('kstDateTime', () => {
  it('shows an ISO instant in Korean time', () => {
    expect(kstDateTime('2026-12-08T15:30:00.000Z')).toBe('2026.12.09 00:30');
    expect(kstDate('2026-12-08T15:30:00.000Z')).toBe('2026.12.09');
  });

  it('shows a dash for a missing or unreadable time', () => {
    expect(kstDateTime(null)).toBe('-');
    expect(kstDateTime('soon')).toBe('-');
    expect(kstDate(null)).toBe('-');
  });
});
