import { describe, expect, it } from 'vitest';
import { dayLabel, deadlineLabel, fullWeekLabel, mondayOf, shiftWeek, weekAgoLabel, weekEndOf, weekLabel, weekRangeText, weeksBetween } from './week';

describe('mondayOf', () => {
  it('returns the Monday of the week in Korean time', () => {
    expect(mondayOf(new Date('2026-12-16T05:00:00Z').getTime())).toBe('2026-12-14');
    expect(mondayOf(new Date('2026-12-14T00:00:00Z').getTime())).toBe('2026-12-14');
  });

  it('keeps Sunday in the week that started six days earlier and turns over at Korean midnight', () => {
    expect(mondayOf(new Date('2026-12-20T14:59:59Z').getTime())).toBe('2026-12-14');
    expect(mondayOf(new Date('2026-12-20T15:00:00Z').getTime())).toBe('2026-12-21');
  });
});

describe('week labels', () => {
  it('moves by whole weeks across a year', () => {
    expect(shiftWeek('2026-12-28', 1)).toBe('2027-01-04');
    expect(shiftWeek('2027-01-04', -1)).toBe('2026-12-28');
    expect(weekEndOf('2026-12-28')).toBe('2027-01-01');
  });

  it('writes the month once when the week stays in one month', () => {
    expect(weekLabel('2026-12-14')).toBe('12월 14일(월) ~ 18일(금)');
    expect(weekLabel('2026-12-28')).toBe('12월 28일(월) ~ 1월 1일(금)');
  });

  it('leaves the weekday out in the collection list', () => {
    expect(weekRangeText('2026-12-14')).toBe('12월 14일 ~ 18일');
    expect(weekRangeText('2026-11-30')).toBe('11월 30일 ~ 12월 4일');
  });

  it('writes the full dates for the sheet', () => {
    expect(fullWeekLabel('2026-12-14')).toBe('2026년 12월 14일 ~ 12월 18일');
    expect(fullWeekLabel('2026-12-28')).toBe('2026년 12월 28일 ~ 2027년 1월 1일');
  });

  it('names how far back the week is', () => {
    expect(weekAgoLabel('2026-12-14', '2026-12-14')).toBe('이번 주');
    expect(weekAgoLabel('2026-12-07', '2026-12-14')).toBe('지난주');
    expect(weekAgoLabel('2026-11-30', '2026-12-14')).toBe('2주 전');
  });

  it('counts the weeks between two Mondays and names a day', () => {
    expect(weeksBetween('2026-12-07', '2026-12-14')).toBe(1);
    expect(weeksBetween('2026-12-14', '2026-12-14')).toBe(0);
    expect(dayLabel('2026-12-18')).toBe('12월 18일(금)');
  });

  it('writes a deadline in Korean time', () => {
    expect(deadlineLabel('2026-12-18T08:30:00.000Z')).toBe('12월 18일(금) 17:30');
    expect(deadlineLabel('not a date')).toBe('-');
  });
});
