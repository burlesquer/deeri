import { describe, expect, it } from 'vitest';
import type { AsanaBooking, AsanaRepeat } from '../../common/asana';
import { clashesOf, toRecurrence, toRepeat, withPlanned } from './recurrence';

/** 아사나 화면이 저장하는 모양과 Deeri의 반복 규칙 */
const PAIRS: readonly [AsanaRepeat, Record<string, unknown>][] = [
  [{ type: 'daily' }, { type: 'daily' }],
  [{ type: 'weekly', weekdays: [1, 3], every: 2 }, { type: 'weekly', data: { days_of_week: [1, 3], frequency: 2 } }],
  [{ type: 'monthlyWeekday', weekday: 1, nth: 3, every: 1 }, { type: 'monthly', data: { days_of_week: [1], nth_weekday: 3, frequency: 1 } }],
  [{ type: 'monthlyWeekday', weekday: 5, nth: 5, every: 1 }, { type: 'monthly', data: { days_of_week: [5], nth_weekday: 5, frequency: 1 } }],
  [{ type: 'monthlyDate', date: 21, every: 3 }, { type: 'monthly', data: { date: 21, frequency: 3 } }],
  [{ type: 'yearly' }, { type: 'yearly', data: { date: 21, month: 11 } }],
  [{ type: 'periodic', days: 3 }, { type: 'periodically', data: { days_after_completion: 3 } }],
];

describe('asana recurrence', () => {
  it.each(PAIRS)('writes %j the way asana stores it', (repeat, wire) => {
    expect(toRecurrence(repeat, '2026-12-21')).toEqual(wire);
  });

  it.each(PAIRS)('reads %j back from what asana stores', (repeat, wire) => {
    expect(toRepeat(wire)).toEqual(repeat);
  });

  it('turns a repeat off with the never type and sorts weekdays', () => {
    expect(toRecurrence(null, '2026-12-21')).toEqual({ type: 'never' });
    expect(toRecurrence({ type: 'weekly', weekdays: [3, 1], every: 1 }, '2026-12-21')).toEqual({
      type: 'weekly',
      data: { days_of_week: [1, 3], frequency: 1 },
    });
  });

  it('reads the extra fields asana adds and a missing frequency as every one', () => {
    expect(toRepeat({ type: 'yearly', data: { date: 18, month: 0, original_due_date: 1800230400000 } })).toEqual({ type: 'yearly' });
    expect(toRepeat({ type: 'weekly', data: { days_of_week: [1, 2, 3, 4, 5] } })).toEqual({ type: 'weekly', weekdays: [1, 2, 3, 4, 5], every: 1 });
    expect(toRepeat({ type: 'daily', data: null })).toEqual({ type: 'daily' });
  });

  it.each([
    ['no repeat', { type: 'never', data: null }],
    ['nothing at all', null],
    ['a missing field', undefined],
    ['an unknown type', { type: 'getname', data: null }],
    ['a weekly repeat without weekdays', { type: 'weekly', data: { frequency: 1 } }],
    ['a weekday out of range', { type: 'weekly', data: { days_of_week: [9], frequency: 1 } }],
    ['a monthly repeat without a date', { type: 'monthly', data: { frequency: 1 } }],
    ['a text instead of an object', 'weekly'],
  ])('reads %s as not repeating', (_name, wire) => {
    expect(toRepeat(wire)).toBeNull();
  });
});

const booking = (patch: Partial<AsanaBooking> = {}): AsanaBooking => ({
  gid: '1',
  floor: '16',
  roomGid: 'r1',
  roomName: 'NAVY ROOM',
  title: '주간 회의',
  day: '2026-12-21',
  startMin: 600,
  endMin: 660,
  ownerName: '김하늘',
  mine: false,
  attending: false,
  attendees: [],
  repeat: null,
  planned: false,
  createdAt: null,
  ...patch,
});
const MONDAYS: AsanaRepeat = { type: 'weekly', weekdays: [1], every: 1 };

describe('asana planned occurrences', () => {
  it('adds the later days of a repeating meeting as planned bookings', () => {
    const all = withPlanned([booking({ repeat: MONDAYS }), booking({ gid: '2', day: '2026-12-22' })], '2026-12-21', '2027-01-04');

    expect(all.map((entry) => [entry.gid, entry.day, entry.planned])).toEqual([
      ['1', '2026-12-21', false],
      ['2', '2026-12-22', false],
      ['1', '2026-12-28', true],
      ['1', '2027-01-04', true],
    ]);
  });

  it('does not plan days before today for a repeating task left open', () => {
    const stale = withPlanned([booking({ day: '2026-12-07', repeat: MONDAYS })], '2026-12-21', '2027-01-04');

    expect(stale.filter((entry) => entry.planned).map((entry) => entry.day)).toEqual(['2026-12-21', '2026-12-28', '2027-01-04']);
  });

  it('finds the days on which a room is already taken at that time', () => {
    const all = withPlanned([booking({ repeat: MONDAYS }), booking({ gid: '2', day: '2026-12-28', title: '외부 미팅', ownerName: '최가람' })], '2026-12-21', '2027-01-11');
    const query = { roomGid: 'r1', startMin: 630, endMin: 690, days: ['2027-01-04', '2026-12-28', '2026-12-29', '2026-12-28'] };

    expect(clashesOf(all, query)).toEqual([
      // 진짜 작업과 반복 예정이 같이 있으면 진짜 작업을 알려 준다.
      { day: '2026-12-28', title: '외부 미팅', ownerName: '최가람' },
      { day: '2027-01-04', title: '주간 회의', ownerName: '김하늘' },
    ]);
    expect(clashesOf(all, { ...query, roomGid: 'r2' })).toEqual([]);
    expect(clashesOf(all, { ...query, startMin: 660, endMin: 720 })).toEqual([]);
  });
});
