import { describe, expect, test } from 'vitest';
import { holidayMapOf, isWeekend, NO_HOLIDAYS, restDayOf, restLabel, yearOfMonth, yearsBetween } from './rest-days';

const HOLIDAYS = holidayMapOf([
  { date: '2026-12-25', name: '성탄절' },
  { date: '2026-10-03', name: '개천절' },
]);

describe('restDayOf', () => {
  test('Saturdays and Sundays rest even without any holiday data', () => {
    expect(restDayOf('2026-12-12', NO_HOLIDAYS)).toEqual({ rest: true, holiday: null });
    expect(restDayOf('2026-12-13', NO_HOLIDAYS)).toEqual({ rest: true, holiday: null });
    expect(isWeekend('2026-12-12')).toBe(true);
  });

  test('a weekday is a working day unless it is a public holiday', () => {
    expect(restDayOf('2026-12-24', HOLIDAYS)).toEqual({ rest: false, holiday: null });
    expect(restDayOf('2026-12-25', HOLIDAYS)).toEqual({ rest: true, holiday: '성탄절' });
    expect(restDayOf('2026-12-25', NO_HOLIDAYS)).toEqual({ rest: false, holiday: null });
  });

  test('a holiday on a weekend keeps its name', () => {
    // 2026-10-03은 토요일
    expect(restDayOf('2026-10-03', HOLIDAYS)).toEqual({ rest: true, holiday: '개천절' });
  });
});

describe('restLabel', () => {
  test('adds the rest-day fact, with the holiday name when there is one', () => {
    expect(restLabel({ rest: false, holiday: null })).toBe('');
    expect(restLabel({ rest: true, holiday: null })).toBe(', 쉬는 날');
    expect(restLabel({ rest: true, holiday: '성탄절' })).toBe(', 쉬는 날(성탄절)');
  });
});

describe('years', () => {
  test('the year of a month and the years a period touches', () => {
    expect(yearOfMonth('2026-12')).toBe(2026);
    expect(yearsBetween('2026-12-30', '2027-01-02')).toEqual([2026, 2027]);
    expect(yearsBetween('2026-03-01', '2026-03-05')).toEqual([2026]);
    expect(yearsBetween('2027-01-02', '2026-12-30')).toEqual([2026, 2027]);
    expect(yearsBetween('', '2026-03-05')).toEqual([2026]);
    expect(yearsBetween('', '')).toEqual([]);
  });
});
