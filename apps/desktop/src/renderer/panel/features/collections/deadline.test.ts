import { describe, expect, it } from 'vitest';
import { NO_HOLIDAYS } from '../../../../common/rest-days';
import { checkDeadline, datesFrom, initialPick, weekDeadline } from './deadline';

const NOW = Date.parse('2026-12-17T07:00:30Z'); // 한국 시간 12월 17일(목) 16:00:30

describe('deadline dates', () => {
  it('offers every day from today that stays within the limit of 31 days, in Korean time', () => {
    const dates = datesFrom(Date.parse('2026-12-17T16:00:00Z'));
    expect(dates[0]).toBe('2026-12-18');
    expect(dates).toHaveLength(31);
    expect(dates.at(-1)).toBe('2027-01-17');
    const now = Date.parse('2026-12-17T15:00:00Z'); // 한국 시간 12월 18일 0시
    expect(Date.parse(`${datesFrom(now).at(-1)}T23:59:00+09:00`) - now).toBeLessThan(31 * 24 * 60 * 60 * 1000);
  });
});

describe('initialPick', () => {
  const dates = datesFrom(NOW);

  it('keeps a deadline that is still ahead', () => {
    expect(initialPick('2026-12-18T08:30:00.000Z', dates, NOW)).toEqual({ date: '2026-12-18', time: '17:30' });
  });

  it('moves a passed deadline to the same time tomorrow', () => {
    expect(initialPick('2026-12-17T01:00:00.000Z', dates, NOW)).toEqual({ date: '2026-12-18', time: '10:00' });
  });

  it('ends with the last day when tomorrow is out of range', () => {
    expect(initialPick('2026-12-16T08:30:00.000Z', ['2026-12-17'], NOW)).toEqual({ date: '2026-12-17', time: '23:59' });
  });
});

describe('checkDeadline', () => {
  it('accepts only a later time', () => {
    expect(checkDeadline({ date: '2026-12-18', time: '17:30' }, NOW)).toEqual({ ok: true, deadline: '2026-12-18T08:30:00.000Z' });
    expect(checkDeadline({ date: '2026-12-17', time: '16:00' }, NOW)).toEqual({
      ok: false,
      message: '서명 기한은 지금보다 뒤여야 합니다.',
    });
  });

  it('asks for the time when it was cleared', () => {
    expect(checkDeadline({ date: '2026-12-18', time: '' }, NOW)).toEqual({ ok: false, message: '시간을 입력해 주세요.' });
  });
});

describe('weekDeadline', () => {
  const at = (kst: string): number => Date.parse(`${kst}:00+09:00`);
  const five = (date: string): string => `${date}T08:00:00.000Z`; // 오후 5시
  const christmas = new Map([['2026-12-25', '성탄절']]);

  it('is five in the afternoon on Friday of this week, whatever time it is now', () => {
    expect(weekDeadline(NOW, NO_HOLIDAYS)).toBe(five('2026-12-18'));
    expect(weekDeadline(at('2026-12-14T00:10'), NO_HOLIDAYS)).toBe(five('2026-12-18'));
  });

  it('is the last day before the holidays at the end of the week', () => {
    expect(weekDeadline(at('2026-12-22T10:00'), christmas)).toBe(five('2026-12-24'));
    const both = new Map([...christmas, ['2026-12-24', '임시공휴일']]);
    expect(weekDeadline(at('2026-12-22T10:00'), both)).toBe(five('2026-12-23'));
  });

  it('moves on to the next week once it has passed, on weekends, and when the whole week is off', () => {
    expect(weekDeadline(at('2026-12-18T17:00'), christmas)).toBe(five('2026-12-24'));
    expect(weekDeadline(at('2026-12-20T09:00'), christmas)).toBe(five('2026-12-24'));
    const week = new Map(['14', '15', '16', '17', '18'].map((day) => [`2026-12-${day}`, '연휴']));
    expect(weekDeadline(at('2026-12-14T09:00'), week)).toBe(five('2026-12-25'));
  });
});
