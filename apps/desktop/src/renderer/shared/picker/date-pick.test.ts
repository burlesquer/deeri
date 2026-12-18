import { describe, expect, it } from 'vitest';
import { NO_HOLIDAYS } from '../../../common/rest-days';
import { canShiftMonth, dateText, parseDateText, pickDays, shiftMonth, startDate } from './date-pick';

const days = (month: string, range = {}) => pickDays({ month, today: '2026-12-17', holidays: NO_HOLIDAYS, range });

describe('pickDays', () => {
  it('always fills six weeks, so that the window keeps its height from month to month', () => {
    for (const month of ['2026-02', '2026-12', '2026-08']) expect(days(month)).toHaveLength(42);
    expect(days('2026-12').slice(0, 3).map((day) => day?.day ?? null)).toEqual([null, null, 1]);
  });

  it('locks the days out of range', () => {
    const open = days('2026-12', { min: '2026-12-17', max: '2026-12-31' }).filter((day) => day && !day.locked);

    expect(open.map((day) => day?.day)).toEqual([17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31]);
    expect(days('2026-12').some((day) => day?.locked)).toBe(false);
  });
});

describe('shiftMonth, canShiftMonth', () => {
  it('goes over the end of the year', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('stops where there is nothing to pick', () => {
    const range = { min: '2026-12-17', max: '2027-01-05' };

    expect(canShiftMonth('2026-12', -1, range)).toBe(false);
    expect(canShiftMonth('2026-12', 1, range)).toBe(true);
    expect(canShiftMonth('2027-01', 1, range)).toBe(false);
    expect(canShiftMonth('2026-12', -1, {})).toBe(true);
  });
});

describe('startDate', () => {
  it('opens at the date, at the fallback when empty, and at the nearest allowed day when out of range', () => {
    expect(startDate('2026-12-18', '2026-12-17', {})).toBe('2026-12-18');
    expect(startDate('', '2026-12-17', {})).toBe('2026-12-17');
    expect(startDate('2026-12-10', '2026-12-17', { min: '2027-01-02' })).toBe('2027-01-02');
  });
});

describe('dateText', () => {
  it('shows the weekday, and the year only for another year', () => {
    expect(dateText('2026-12-18', '2026-12-17')).toBe('12월 18일(금)');
    expect(dateText('2027-01-05', '2026-12-17')).toBe('2027.1.5(화)');
    expect(dateText('', '2026-12-17')).toBe('');
  });
});

describe('parseDateText', () => {
  const parse = (text: string, base = '2026-12-18', range = {}) => parseDateText(text, base, range);

  it.each([
    ['2026-12-22', '2026-12-22'],
    ['20261222', '2026-12-22'],
    ['26.12.22', '2026-12-22'],
    ['12/22', '2026-12-22'],
    ['1222', '2026-12-22'],
    ['12월 22일(화)', '2026-12-22'],
    ['2027.1.5(화)', '2027-01-05'],
    ['22', '2026-12-22'],
  ])('reads %s', (text, expected) => {
    expect(parse(text)).toBe(expected);
  });

  it('takes the year nearest to the date in the field when no year is written', () => {
    expect(parse('1/5')).toBe('2027-01-05');
    expect(parse('1/6', '2026-01-05')).toBe('2026-01-06');
  });

  it('takes the year or month that is in range', () => {
    expect(parse('12/25', '2026-12-01', { max: '2026-12-17' })).toBe('2025-12-25');
    expect(parse('5', '2026-12-18', { min: '2026-12-17' })).toBe('2027-01-05');
  });

  it('refuses a day that does not exist, is out of range, or is not a date', () => {
    expect(parse('2/30')).toBeNull();
    expect(parse('13/1')).toBeNull();
    expect(parse('2026-12-01', '2026-12-18', { min: '2026-12-17' })).toBeNull();
    expect(parse('내일')).toBeNull();
    expect(parse('')).toBeNull();
  });
});
