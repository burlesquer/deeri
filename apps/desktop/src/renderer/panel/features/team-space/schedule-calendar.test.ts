import type { ScheduleEntryDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  cellLabel,
  dayHeading,
  entriesOn,
  entryMeta,
  entryWho,
  initialDay,
  isNewEntry,
  monthSummary,
  scheduleCells,
} from './schedule-calendar';

const BASELINE = '2026-12-09T00:00:00.000Z';

const entry = (patch: Partial<ScheduleEntryDto> = {}): ScheduleEntryDto => ({
  id: 's1',
  userId: 'u2',
  nickname: '혁이',
  name: '김민혁',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  title: '연차',
  startDate: '2026-12-10',
  endDate: '2026-12-10',
  allDay: true,
  startTime: null,
  endTime: null,
  createdAt: '2026-12-08T00:00:00.000Z',
  mine: false,
  ...patch,
});

describe('isNewEntry', () => {
  it('is new when someone else made it after the baseline', () => {
    expect(isNewEntry(entry({ createdAt: '2026-12-09T01:00:00.000Z' }), BASELINE)).toBe(true);
  });

  it('is not new when it is mine, older than the baseline, or exactly at it', () => {
    expect(isNewEntry(entry({ createdAt: '2026-12-09T01:00:00.000Z', mine: true }), BASELINE)).toBe(false);
    expect(isNewEntry(entry({ createdAt: '2026-12-08T23:59:59.000Z' }), BASELINE)).toBe(false);
    expect(isNewEntry(entry({ createdAt: BASELINE }), BASELINE)).toBe(false);
  });

  it('is not new while there is no baseline yet', () => {
    expect(isNewEntry(entry({ createdAt: '2026-12-09T01:00:00.000Z' }), null)).toBe(false);
  });
});

describe('entriesOn', () => {
  it('finds one-day entries and every day of a multi-day entry, end day included', () => {
    const trip = entry({ id: 'trip', startDate: '2026-12-10', endDate: '2026-12-12' });
    const single = entry({ id: 'one', startDate: '2026-12-11', endDate: '2026-12-11' });

    expect(entriesOn([trip, single], '2026-12-09').map((found) => found.id)).toEqual([]);
    expect(entriesOn([trip, single], '2026-12-10').map((found) => found.id)).toEqual(['trip']);
    expect(entriesOn([trip, single], '2026-12-11').map((found) => found.id)).toEqual(['trip', 'one']);
    expect(entriesOn([trip, single], '2026-12-12').map((found) => found.id)).toEqual(['trip']);
  });
});

describe('scheduleCells', () => {
  const entries = [
    entry({ id: 'a', startDate: '2026-11-30', endDate: '2026-12-02' }),
    entry({ id: 'b', startDate: '2026-12-02', endDate: '2026-12-02', createdAt: '2026-12-09T03:00:00.000Z' }),
  ];
  const cells = scheduleCells('2026-12', entries, '2026-12-10', BASELINE).flat();
  const cell = (day: number) => cells.find((found) => found?.day === day);

  it('lays December 2026 out from Tuesday, with blanks around it', () => {
    expect(cells.slice(0, 3).map((found) => found?.day ?? null)).toEqual([null, null, 1]);
  });

  it('counts the entries covering each day, multi-day entries on each of their days', () => {
    expect(cell(1)).toMatchObject({ date: '2026-12-01', count: 1, hasNew: false });
    expect(cell(2)).toMatchObject({ count: 2, hasNew: true });
    expect(cell(3)).toMatchObject({ count: 0, hasNew: false });
  });

  it('marks today and lets every day, future included, be picked', () => {
    expect(cell(10)?.isToday).toBe(true);
    expect(cell(31)).toMatchObject({ isToday: false, count: 0 });
  });
});

describe('monthSummary', () => {
  it('counts the entries of the month and the new ones', () => {
    const entries = [entry(), entry({ id: 's2', createdAt: '2026-12-09T03:00:00.000Z' })];

    expect(monthSummary(entries, BASELINE)).toBe('일정 2건 · 새 일정 1건');
    expect(monthSummary([entry()], BASELINE)).toBe('일정 1건');
    expect(monthSummary([], BASELINE)).toBe('일정 0건');
  });
});

describe('initialDay', () => {
  it('picks today in this month and the first day in any other month', () => {
    expect(initialDay('2026-12', '2026-12-10')).toBe('2026-12-10');
    expect(initialDay('2027-01', '2026-12-10')).toBe('2027-01-01');
  });
});

describe('dayHeading', () => {
  it('names the day with its weekday and count', () => {
    expect(dayHeading('2026-12-10', 3)).toBe('12월 10일 (목) · 3건');
    expect(dayHeading('2026-12-13', 0)).toBe('12월 13일 (일) · 0건');
  });

  it('puts the holiday name right after the date', () => {
    expect(dayHeading('2026-12-25', 1, '성탄절')).toBe('12월 25일 (금) · 성탄절 · 1건');
    expect(dayHeading('2026-12-24', 1, null)).toBe('12월 24일 (목) · 1건');
  });
});

describe('rest days in the schedule calendar', () => {
  const HOLIDAYS = new Map([['2026-12-25', '성탄절']]);
  const cellOf = (date: string, holidays?: ReadonlyMap<string, string>) => {
    const found = scheduleCells('2026-12', [], '2026-12-10', null, holidays)
      .flat()
      .find((cell) => cell?.date === date);
    if (!found) throw new Error(`no cell for ${date}`);
    return found;
  };

  it('marks weekends even without holiday data, and holidays when it has them', () => {
    expect(cellOf('2026-12-12').rest).toEqual({ rest: true, holiday: null });
    expect(cellOf('2026-12-13').rest).toEqual({ rest: true, holiday: null });
    expect(cellOf('2026-12-25').rest).toEqual({ rest: false, holiday: null });
    expect(cellOf('2026-12-25', HOLIDAYS).rest).toEqual({ rest: true, holiday: '성탄절' });
    expect(cellOf('2026-12-24', HOLIDAYS).rest).toEqual({ rest: false, holiday: null });
  });

  it('says so in the cell label', () => {
    expect(cellLabel(cellOf('2026-12-10'))).toBe('10일 오늘');
    expect(cellLabel(cellOf('2026-12-12'))).toBe('12일, 쉬는 날');
    expect(cellLabel(cellOf('2026-12-25', HOLIDAYS))).toBe('25일, 쉬는 날(성탄절)');
    expect(cellLabel({ ...cellOf('2026-12-25', HOLIDAYS), count: 2, hasNew: true })).toBe(
      '25일, 쉬는 날(성탄절), 일정 2건, 새 일정 있음',
    );
  });
});

describe('entryMeta and entryWho', () => {
  it('shows an all-day entry, one day or several', () => {
    expect(entryMeta(entry())).toBe('종일');
    expect(entryMeta(entry({ endDate: '2026-12-11' }))).toBe('종일 · 12.10 ~ 12.11');
  });

  it('shows a timed entry, one day or several', () => {
    const timed = entry({ allDay: false, startTime: '14:00', endTime: '18:00' });

    expect(entryMeta(timed)).toBe('14:00 ~ 18:00');
    expect(entryMeta({ ...timed, endDate: '2026-12-11' })).toBe('12.10 14:00 ~ 12.11 18:00');
  });

  it('shows the nickname with the real name when there is one', () => {
    expect(entryWho(entry())).toBe('혁이 (김민혁)');
    expect(entryWho(entry({ name: null }))).toBe('혁이');
  });
});
