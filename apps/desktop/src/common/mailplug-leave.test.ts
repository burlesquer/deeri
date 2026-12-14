import { describe, expect, test } from 'vitest';
import type { MailplugAnnual, MailplugLeave } from './mailplug';
import {
  annualBar,
  currentAnnual,
  DAY_SEC,
  dayLabel,
  daysBetween,
  estimateSpendSec,
  formatAmount,
  HALF_DAY_SEC,
  leaveDays,
  leaveLabel,
  leavesOn,
  periodLabel,
} from './mailplug-leave';

const leave = (over: Partial<MailplugLeave>): MailplugLeave => ({
  id: 1,
  name: '홍길동',
  position: '선임',
  mine: false,
  form: '연차',
  from: '2026-12-24',
  to: '2026-12-24',
  kind: 'full',
  state: 'approve',
  ...over,
});

const annual = (over: Partial<MailplugAnnual>): MailplugAnnual => ({
  from: '2026-01-01',
  to: '2027-01-01',
  totalSec: 15 * DAY_SEC,
  usedSec: 0,
  waitSec: 0,
  remainSec: 15 * DAY_SEC,
  ...over,
});

describe('formatAmount', () => {
  test('writes days and hours the way the mailplug screen does', () => {
    expect(formatAmount(5 * DAY_SEC + HALF_DAY_SEC)).toBe('5d 4h');
    expect(formatAmount(2 * DAY_SEC)).toBe('2d');
    expect(formatAmount(HALF_DAY_SEC)).toBe('4h');
  });

  test('writes zero as 0h', () => {
    expect(formatAmount(0)).toBe('0h');
    expect(formatAmount(-100)).toBe('0h');
  });

  test('writes an overused amount with a minus sign', () => {
    expect(formatAmount(-HALF_DAY_SEC)).toBe('-4h');
    expect(formatAmount(-(DAY_SEC + HALF_DAY_SEC))).toBe('-1d 4h');
    expect(formatAmount(-2 * DAY_SEC)).toBe('-2d');
  });
});

describe('labels', () => {
  test('calls a half-day annual leave 반차', () => {
    expect(leaveLabel('연차', 'pm')).toBe('반차 · 오후');
    expect(leaveLabel('연차', 'full')).toBe('연차 · 종일');
    expect(leaveLabel('경조휴가', 'full')).toBe('경조휴가 · 종일');
  });

  test('labels a day with its weekday and a range with both ends', () => {
    expect(dayLabel('2026-12-24')).toBe('12.24(목)');
    expect(periodLabel('2026-12-24', '2026-12-24')).toBe('12.24(목)');
    expect(periodLabel('2026-10-12', '2026-10-13')).toBe('10.12(월) ~ 10.13(화)');
  });
});

describe('daysBetween', () => {
  test('lists every day across a month boundary', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });

  test('returns nothing when the range is reversed or not a date', () => {
    expect(daysBetween('2026-12-02', '2026-12-01')).toEqual([]);
    expect(daysBetween('nope', '2026-12-01')).toEqual([]);
  });
});

describe('estimateSpendSec', () => {
  test('skips weekends for a full-day range', () => {
    // 2026-12-25(금) ~ 2026-12-28(월): 토, 일은 빠진다.
    expect(estimateSpendSec('full', '2026-12-25', '2026-12-28')).toBe(2 * DAY_SEC);
  });

  test('counts half a day for a half-day leave on a weekday and nothing on a weekend', () => {
    expect(estimateSpendSec('am', '2026-12-24', '2026-12-24')).toBe(HALF_DAY_SEC);
    expect(estimateSpendSec('pm', '2026-12-26', '2026-12-26')).toBe(0);
  });
});

describe('estimateSpendSec with known public holidays', () => {
  const HOLIDAYS = new Map([['2026-12-25', '성탄절']]);

  test('skips a public holiday on a weekday as well as the weekend', () => {
    // 2026-12-24(목) ~ 2026-12-28(월): 25일(금)은 성탄절, 토·일은 주말 → 목, 월 이틀
    expect(estimateSpendSec('full', '2026-12-24', '2026-12-28', HOLIDAYS)).toBe(2 * DAY_SEC);
    expect(estimateSpendSec('full', '2026-12-24', '2026-12-28')).toBe(3 * DAY_SEC);
    expect(estimateSpendSec('full', '2026-12-24', '2026-12-28', new Set(['2026-12-25']))).toBe(2 * DAY_SEC);
  });

  test('a half day on a public holiday spends nothing', () => {
    expect(estimateSpendSec('am', '2026-12-25', '2026-12-25', HOLIDAYS)).toBe(0);
    expect(estimateSpendSec('am', '2026-12-25', '2026-12-25')).toBe(HALF_DAY_SEC);
  });

  test('a holiday that falls on a weekend is not subtracted twice', () => {
    // 2026-10-03(토) 개천절
    expect(estimateSpendSec('full', '2026-10-02', '2026-10-05', new Map([['2026-10-03', '개천절']]))).toBe(2 * DAY_SEC);
  });
});

describe('currentAnnual', () => {
  const thisYear = annual({});
  const nextYear = annual({ from: '2027-01-01', to: '2028-01-01' });

  test('picks the year that contains today', () => {
    expect(currentAnnual([nextYear, thisYear], '2026-12-10')).toBe(thisYear);
    expect(currentAnnual([thisYear, nextYear], '2027-01-01')).toBe(nextYear);
  });

  test('falls back to the latest year, or null when there is none', () => {
    expect(currentAnnual([thisYear], '2030-01-01')).toBe(thisYear);
    expect(currentAnnual([], '2026-12-10')).toBeNull();
  });
});

describe('annualBar', () => {
  test('splits the bar into used, waiting and remaining half-days', () => {
    const bar = annualBar(annual({ usedSec: 8.5 * DAY_SEC, waitSec: DAY_SEC }));
    expect(bar).toEqual({ used: 17, wait: 2, rest: 11 });
  });

  test('never draws more cells than the total', () => {
    const bar = annualBar(annual({ totalSec: DAY_SEC, usedSec: 3 * DAY_SEC, waitSec: DAY_SEC }));
    expect(bar).toEqual({ used: 2, wait: 0, rest: 0 });
  });
});

describe('leaveDays', () => {
  test('counts people per day and marks my leave', () => {
    const days = leaveDays(
      [
        leave({ id: 1, mine: true, state: 'wait' }),
        leave({ id: 2, name: '최민준' }),
        leave({ id: 3, name: '이도윤', from: '2026-12-30', to: '2027-01-02' }),
      ],
      '2026-12',
    );
    expect(days.get('2026-12-24')).toEqual({ count: 2, mine: 'wait' });
    expect(days.get('2026-12-31')).toEqual({ count: 1, mine: null });
    // 다른 달로 넘어간 날은 이 달의 달력에 올리지 않는다.
    expect(days.has('2027-01-01')).toBe(false);
  });

  test('ignores rejected leaves and prefers an approved leave of mine over a waiting one', () => {
    const days = leaveDays(
      [
        leave({ id: 1, mine: true, state: 'reject' }),
        leave({ id: 2, mine: true, state: 'wait', kind: 'am' }),
        leave({ id: 3, mine: true, state: 'approve', kind: 'pm' }),
      ],
      '2026-12',
    );
    expect(days.get('2026-12-24')).toEqual({ count: 2, mine: 'approve' });
  });
});

describe('leavesOn', () => {
  test('puts my leave first, then sorts by name', () => {
    const found = leavesOn(
      [leave({ id: 1, name: '최민준' }), leave({ id: 2, name: '가나다' }), leave({ id: 3, name: '홍길동', mine: true })],
      '2026-12-24',
    );
    expect(found.map((entry) => entry.id)).toEqual([3, 2, 1]);
  });

  test('leaves out other days and rejected leaves', () => {
    const found = leavesOn([leave({ id: 1, state: 'reject' }), leave({ id: 2, from: '2026-12-25', to: '2026-12-25' })], '2026-12-24');
    expect(found).toEqual([]);
  });
});
