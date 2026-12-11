import { describe, expect, it } from 'vitest';
import { calendarCells, initialSelection, monthWeeks, WEEKDAY_LABELS } from './calendar';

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

describe('calendarCells', () => {
  const days = [
    { date: '2026-12-03', total: 12300 },
    { date: '2026-12-09', total: 8000 },
  ];
  const cells = calendarCells('2026-12', days, '2026-12-09').flat();
  const cell = (day: number) => cells.find((entry) => entry?.day === day);

  it('keeps blanks as null', () => {
    expect(cells.slice(0, 2)).toEqual([null, null]);
  });

  it('marks the days with usage and leaves the others without a total', () => {
    expect(cell(3)).toMatchObject({ date: '2026-12-03', total: 12300 });
    expect(cell(4)).toMatchObject({ date: '2026-12-04', total: null });
  });

  it('highlights today and makes later days inert', () => {
    expect(cell(9)).toMatchObject({ isToday: true, isFuture: false, total: 8000 });
    expect(cell(8)).toMatchObject({ isToday: false, isFuture: false });
    expect(cell(10)).toMatchObject({ isToday: false, isFuture: true });
  });

  it('has no today and no future days in a past month', () => {
    const past = calendarCells('2026-11', [], '2026-12-09').flat();

    expect(past.some((entry) => entry?.isToday || entry?.isFuture)).toBe(false);
  });
});

describe('initialSelection', () => {
  it('selects today in the current month', () => {
    expect(initialSelection('2026-12', [{ date: '2026-12-03' }], '2026-12-09')).toBe('2026-12-09');
  });

  it('selects the last day with usage in a past month, or nothing', () => {
    expect(initialSelection('2026-11', [{ date: '2026-11-02' }, { date: '2026-11-20' }], '2026-12-09')).toBe('2026-11-20');
    expect(initialSelection('2026-11', [], '2026-12-09')).toBeNull();
  });
});
