import { describe, expect, it } from 'vitest';
import type { AsanaRepeat } from './asana';
import {
  anchorRepeat,
  defaultRepeat,
  mayFallOnWeekend,
  nextRepeatDay,
  nthOf,
  repeatDaysAfter,
  repeatHorizon,
  repeatKind,
  repeatLabel,
  sameRepeat,
  toggleWeekday,
  weekdayOf,
} from './asana-repeat';

/** 2027년 1월 18일은 월요일이다. */
const MONDAY = '2027-01-18';
const weekly = (weekdays: number[], every = 1): AsanaRepeat => ({ type: 'weekly', weekdays, every });

describe('asana repeat: the next occurrence', () => {
  it('follows the chosen weekdays and skips the weekend', () => {
    expect(weekdayOf(MONDAY)).toBe(1);
    expect(nextRepeatDay(MONDAY, weekly([1, 2, 3, 4, 5]))).toBe('2027-01-19');
    expect(nextRepeatDay('2027-01-22', weekly([1, 2, 3, 4, 5]))).toBe('2027-01-25');
    expect(nextRepeatDay(MONDAY, weekly([1]))).toBe('2027-01-25');
    expect(nextRepeatDay('2027-01-16', weekly([0, 6]))).toBe('2027-01-17');
  });

  it('jumps whole weeks once the weekdays of this week are used up', () => {
    expect(nextRepeatDay(MONDAY, weekly([1], 12))).toBe('2027-04-12');
    expect(nextRepeatDay(MONDAY, weekly([1, 3], 2))).toBe('2027-01-20');
    expect(nextRepeatDay('2027-01-20', weekly([1, 3], 2))).toBe('2027-02-01');
  });

  it('includes the weekend for an everyday repeat set in asana', () => {
    expect(nextRepeatDay('2027-01-22', { type: 'daily' })).toBe('2027-01-23');
  });

  it('finds the nth weekday of a later month, the fifth meaning the last', () => {
    expect(nextRepeatDay(MONDAY, { type: 'monthlyWeekday', weekday: 1, nth: 3, every: 1 })).toBe('2027-02-15');
    expect(nextRepeatDay(MONDAY, { type: 'monthlyWeekday', weekday: 1, nth: 3, every: 12 })).toBe('2028-01-17');
    expect(nextRepeatDay('2027-01-04', { type: 'monthlyWeekday', weekday: 1, nth: 1, every: 1 })).toBe('2027-02-01');
    // 2027년 3월의 마지막 월요일은 29일, 4월은 26일이다.
    expect(nextRepeatDay('2027-03-29', { type: 'monthlyWeekday', weekday: 1, nth: 5, every: 1 })).toBe('2027-04-26');
  });

  it('pulls a missing date back to the end of the month and returns to it afterwards', () => {
    const monthly: AsanaRepeat = { type: 'monthlyDate', date: 31, every: 1 };
    expect(nextRepeatDay('2027-01-31', monthly)).toBe('2027-02-28');
    expect(nextRepeatDay('2027-02-28', monthly)).toBe('2027-03-31');
    expect(nextRepeatDay('2027-11-21', { type: 'monthlyDate', date: 21, every: 3 })).toBe('2028-02-21');
  });

  it('repeats yearly on the same date and after a fixed number of days', () => {
    expect(nextRepeatDay(MONDAY, { type: 'yearly' })).toBe('2028-01-18');
    expect(nextRepeatDay('2028-02-29', { type: 'yearly' })).toBe('2029-02-28');
    expect(nextRepeatDay(MONDAY, { type: 'periodic', days: 3 })).toBe('2027-01-21');
  });
});

describe('asana repeat: looking ahead', () => {
  it('lists the occurrences after the first day up to the horizon', () => {
    expect(repeatDaysAfter(MONDAY, weekly([1]), '2027-02-08')).toEqual(['2027-01-25', '2027-02-01', '2027-02-08']);
    expect(repeatDaysAfter(MONDAY, weekly([1]), MONDAY)).toEqual([]);
    expect(repeatDaysAfter(MONDAY, { type: 'yearly' }, '2027-12-31')).toEqual([]);
    // 「정기적으로」는 끝낸 날부터 세므로 바로 다음 한 번만 안다.
    expect(repeatDaysAfter(MONDAY, { type: 'periodic', days: 3 }, '2027-03-01')).toEqual(['2027-01-21']);
  });

  it('looks three months ahead, ending on the last day of a shorter month', () => {
    expect(repeatHorizon('2026-12-21')).toBe('2027-03-21');
    expect(repeatHorizon('2026-11-30')).toBe('2027-02-28');
  });

  it('stops instead of looping on a day it cannot read', () => {
    expect(repeatDaysAfter('nonsense', weekly([1]), '2027-02-08')).toEqual([]);
  });
});

describe('asana repeat: the settings screen', () => {
  it('starts each kind from the first day', () => {
    expect(defaultRepeat('daily', MONDAY)).toEqual(weekly([1, 2, 3, 4, 5]));
    expect(defaultRepeat('weekly', MONDAY)).toEqual(weekly([1]));
    expect(defaultRepeat('daily', '2027-01-23')).toEqual(weekly([1, 2, 3, 4, 5, 6]));
    expect(defaultRepeat('monthly', MONDAY)).toEqual({ type: 'monthlyWeekday', weekday: 1, nth: 3, every: 1 });
    expect(defaultRepeat('yearly', MONDAY)).toEqual({ type: 'yearly' });
    expect(defaultRepeat('periodic', MONDAY)).toEqual({ type: 'periodic', days: 7 });
    expect(defaultRepeat('custom', MONDAY)).toEqual(weekly([1], 2));
  });

  it('counts the fifth weekday of a month as the last one', () => {
    expect(nthOf('2027-03-01')).toBe(1);
    expect(nthOf('2027-03-22')).toBe(4);
    expect(nthOf('2027-03-29')).toBe(5);
    expect(nthOf('2027-03-31')).toBe(5);
  });

  it('shows a stored repeat under the tab that can express it', () => {
    expect(repeatKind({ type: 'daily' })).toBe('daily');
    expect(repeatKind(weekly([1, 2, 3, 4, 5]))).toBe('daily');
    expect(repeatKind(weekly([1, 3]))).toBe('weekly');
    expect(repeatKind(weekly([1], 2))).toBe('custom');
    expect(repeatKind({ type: 'monthlyWeekday', weekday: 1, nth: 3, every: 1 })).toBe('monthly');
    expect(repeatKind({ type: 'monthlyDate', date: 21, every: 1 })).toBe('monthly');
    expect(repeatKind({ type: 'monthlyDate', date: 21, every: 3 })).toBe('custom');
    expect(repeatKind({ type: 'yearly' })).toBe('yearly');
    expect(repeatKind({ type: 'periodic', days: 3 })).toBe('periodic');
  });

  it('toggles weekdays but keeps the weekday of the first day', () => {
    expect(toggleWeekday([1], 3, MONDAY)).toEqual([1, 3]);
    expect(toggleWeekday([1, 3], 3, MONDAY)).toEqual([1]);
    expect(toggleWeekday([1, 3], 1, MONDAY)).toEqual([1, 3]);
  });

  it('moves the date-bound parts of a repeat along with the meeting', () => {
    const tuesday = '2027-01-26';
    expect(anchorRepeat(weekly([1]), tuesday)).toEqual(weekly([2]));
    expect(anchorRepeat(weekly([1, 3]), tuesday)).toEqual(weekly([1, 2, 3]));
    expect(anchorRepeat(weekly([1, 2]), tuesday)).toEqual(weekly([1, 2]));
    expect(anchorRepeat(weekly([2, 1, 2]), tuesday)).toEqual(weekly([1, 2]));
    expect(anchorRepeat({ type: 'monthlyWeekday', weekday: 1, nth: 3, every: 1 }, tuesday)).toEqual({ type: 'monthlyWeekday', weekday: 2, nth: 4, every: 1 });
    expect(anchorRepeat({ type: 'monthlyDate', date: 18, every: 3 }, tuesday)).toEqual({ type: 'monthlyDate', date: 26, every: 3 });
    expect(anchorRepeat({ type: 'periodic', days: 3 }, tuesday)).toEqual({ type: 'periodic', days: 3 });
  });

  it('compares repeats without minding the order of weekdays', () => {
    expect(sameRepeat(weekly([3, 1]), weekly([1, 3]))).toBe(true);
    expect(sameRepeat(weekly([1]), weekly([1], 2))).toBe(false);
    expect(sameRepeat(null, null)).toBe(true);
    expect(sameRepeat(null, { type: 'yearly' })).toBe(false);
  });

  it('warns about weekends only for repeats that go by date', () => {
    expect(mayFallOnWeekend(weekly([1]))).toBe(false);
    expect(mayFallOnWeekend({ type: 'monthlyWeekday', weekday: 1, nth: 3, every: 1 })).toBe(false);
    expect(mayFallOnWeekend({ type: 'monthlyDate', date: 21, every: 1 })).toBe(true);
    expect(mayFallOnWeekend({ type: 'yearly' })).toBe(true);
    expect(mayFallOnWeekend({ type: 'periodic', days: 3 })).toBe(true);
  });
});

describe('asana repeat: labels', () => {
  it.each<[AsanaRepeat, string]>([
    [{ type: 'daily' }, '매일 (주말 포함)'],
    [weekly([1, 2, 3, 4, 5]), '매일 (월~금)'],
    [weekly([3, 1]), '매주 월·수'],
    [weekly([1, 3], 2), '2주마다 월·수'],
    [{ type: 'monthlyWeekday', weekday: 1, nth: 3, every: 1 }, '매월 셋째 월요일'],
    [{ type: 'monthlyWeekday', weekday: 5, nth: 5, every: 1 }, '매월 마지막 금요일'],
    [{ type: 'monthlyDate', date: 21, every: 1 }, '매월 21일'],
    [{ type: 'monthlyDate', date: 21, every: 3 }, '3개월마다 21일'],
    [{ type: 'yearly' }, '매년 1월 18일'],
    [{ type: 'periodic', days: 3 }, '끝난 뒤 3일마다'],
  ])('%j reads as %s', (repeat, label) => {
    expect(repeatLabel(repeat, MONDAY)).toBe(label);
  });
});
