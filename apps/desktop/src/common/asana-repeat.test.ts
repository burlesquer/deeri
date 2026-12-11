import { describe, expect, it } from 'vitest';
import type { AsanaBooking } from './asana';
import {
  defaultRepeat,
  repeatDays,
  repeatNotice,
  repeatSummary,
  repeatUntil,
  toggleWeekday,
  weekdayOf,
} from './asana-repeat';

const WEDNESDAY = '2026-12-09';

describe('asana repeat', () => {
  it('starts with the weekday of the first day for four weeks', () => {
    expect(weekdayOf(WEDNESDAY)).toBe(3);
    expect(defaultRepeat(WEDNESDAY)).toEqual({ weekdays: [3], weeks: 4 });
  });

  it('lists every chosen weekday from the first day through the last week', () => {
    expect(repeatDays(WEDNESDAY, { weekdays: [3], weeks: 4 })).toEqual(['2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
    expect(repeatDays(WEDNESDAY, { weekdays: [1, 3], weeks: 2 })).toEqual(['2026-12-09', '2026-12-14', '2026-12-16', '2026-12-21']);
    expect(repeatUntil(WEDNESDAY, { weekdays: [3], weeks: 4 })).toBe('2027-01-05');
  });

  it('crosses into the next year', () => {
    expect(repeatDays('2026-12-30', { weekdays: [3], weeks: 2 })).toEqual(['2026-12-30', '2027-01-06']);
  });

  it('toggles weekdays but never drops the weekday of the first day', () => {
    const repeat = defaultRepeat(WEDNESDAY);

    const withFriday = toggleWeekday(toggleWeekday(repeat, 5, WEDNESDAY), 1, WEDNESDAY);

    expect(withFriday.weekdays).toEqual([1, 3, 5]);
    expect(toggleWeekday(withFriday, 5, WEDNESDAY).weekdays).toEqual([1, 3]);
    expect(toggleWeekday(withFriday, 3, WEDNESDAY)).toBe(withFriday);
    expect(repeat.weekdays).toEqual([3]);
  });

  it('summarises with Monday first', () => {
    expect(repeatSummary({ weekdays: [0, 5, 1], weeks: 12 })).toBe('매주 월·금·일 · 12주');
  });

  it('tells what was booked, skipped and failed', () => {
    const created = [{}, {}] as AsanaBooking[];

    expect(repeatNotice({ created, skipped: [], failed: [] })).toBe('2건 예약했습니다.');
    expect(repeatNotice({ created, skipped: ['a'], failed: ['b', 'c'] })).toBe(
      '2건 예약했습니다. 겹치거나 지난 1건은 건너뛰었습니다. 2건은 예약하지 못했습니다. 내 예약에서 확인해 주세요.',
    );
  });
});
