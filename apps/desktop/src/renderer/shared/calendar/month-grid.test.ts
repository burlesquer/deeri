import { describe, expect, it } from 'vitest';
import { NO_HOLIDAYS } from '../../../common/rest-days';
import { cellLabel, dayHeading, monthCells, monthWeeks, WEEKDAY_LABELS } from './month-grid';

const HOLIDAYS = new Map([['2026-12-25', '성탄절']]);
const TODAY = '2026-12-10';
const cellOf = (date: string, holidays: ReadonlyMap<string, string> = NO_HOLIDAYS) => {
  const found = monthCells(date.slice(0, 7), TODAY, holidays)
    .flat()
    .find((cell) => cell?.date === date);
  if (!found) throw new Error(`no cell for ${date}`);
  return found;
};

describe('monthWeeks', () => {
  it('starts the week on Sunday', () => {
    expect(WEEKDAY_LABELS).toEqual(['일', '월', '화', '수', '목', '금', '토']);
  });

  it('lays out December 2026, which starts on a Tuesday', () => {
    const weeks = monthWeeks('2026-12');

    expect(weeks[0]).toEqual([null, null, 1, 2, 3, 4, 5]);
    expect(weeks.at(-1)).toEqual([27, 28, 29, 30, 31, null, null]);
    expect(weeks).toHaveLength(5);
  });

  it('needs only four rows for February 2026, which starts on a Sunday', () => {
    const weeks = monthWeeks('2026-02');

    expect(weeks).toHaveLength(4);
    expect(weeks[0]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(weeks[3]).toEqual([22, 23, 24, 25, 26, 27, 28]);
  });

  it('needs six rows when a 31-day month starts on a Saturday', () => {
    const weeks = monthWeeks('2026-08');

    expect(weeks).toHaveLength(6);
    expect(weeks[0]).toEqual([null, null, null, null, null, null, 1]);
    expect(weeks[5]).toEqual([30, 31, null, null, null, null, null]);
  });

  it('includes February 29 in a leap year', () => {
    expect(monthWeeks('2024-02').flat()).toContain(29);
    expect(monthWeeks('2025-02').flat()).not.toContain(29);
  });

  it('always fills whole weeks and lists every day once, in order', () => {
    for (const month of ['2025-01', '2025-06', '2026-02', '2026-08', '2026-12']) {
      const weeks = monthWeeks(month);
      const days = weeks.flat().filter((day): day is number => day !== null);

      expect(weeks.every((week) => week.length === 7)).toBe(true);
      expect(days).toEqual(days.map((_, index) => index + 1));
    }
  });
});

describe('monthCells', () => {
  it('keeps blanks as null', () => {
    const cells = monthCells('2026-12', TODAY, NO_HOLIDAYS).flat();

    expect(cells.slice(0, 3).map((cell) => cell?.day ?? null)).toEqual([null, null, 1]);
  });

  it('marks today and the days after it', () => {
    expect(cellOf('2026-12-09')).toMatchObject({ isToday: false, isFuture: false });
    expect(cellOf('2026-12-10')).toMatchObject({ isToday: true, isFuture: false });
    expect(cellOf('2026-12-11')).toMatchObject({ isToday: false, isFuture: true });
  });

  it('marks weekends even without holiday data, and holidays when it has them', () => {
    expect(cellOf('2026-12-12').rest).toEqual({ rest: true, holiday: null });
    expect(cellOf('2026-12-25').rest).toEqual({ rest: false, holiday: null });
    expect(cellOf('2026-12-25', HOLIDAYS).rest).toEqual({ rest: true, holiday: '성탄절' });
    expect(cellOf('2026-12-24', HOLIDAYS).rest).toEqual({ rest: false, holiday: null });
  });
});

describe('cellLabel', () => {
  it('reads the day, the rest day, then what the screen adds', () => {
    expect(cellLabel(cellOf('2026-12-10'), null)).toBe('10일 오늘');
    expect(cellLabel(cellOf('2026-12-12'), null)).toBe('12일, 쉬는 날');
    expect(cellLabel(cellOf('2026-12-25', HOLIDAYS), '2명 휴가')).toBe('25일, 쉬는 날(성탄절), 2명 휴가');
  });
});

describe('dayHeading', () => {
  it('names the day with its weekday, the holiday, then the detail', () => {
    expect(dayHeading('2026-12-10', null, '3건')).toBe('12월 10일 (목) · 3건');
    expect(dayHeading('2026-12-25', '성탄절', '플랫폼팀 0명')).toBe('12월 25일 (금) · 성탄절 · 플랫폼팀 0명');
  });
});
