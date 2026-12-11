import { describe, expect, it } from 'vitest';
import {
  dayLabel,
  formatDuration,
  formatMin,
  kstMoment,
  kstNowMinutes,
  kstToday,
  overlaps,
  parseTaskName,
  shiftDay,
  taskName,
  toIso,
} from './asana-time';

describe('asana time', () => {
  it('formats minutes of the day and durations', () => {
    expect(formatMin(540)).toBe('09:00');
    expect(formatMin(870)).toBe('14:30');
    expect(formatDuration(60)).toBe('1시간');
    expect(formatDuration(90)).toBe('1시간 30분');
    expect(formatDuration(10)).toBe('10분');
    expect(formatDuration(0)).toBe('0분');
  });

  it('reads the Korean day and minute regardless of the machine time zone', () => {
    const lateUtc = new Date('2026-12-08T16:05:00.000Z');

    expect(kstToday(lateUtc)).toBe('2026-12-09');
    expect(kstNowMinutes(lateUtc)).toBe(65);
    expect(kstMoment('2026-12-09T05:00:00.000Z')).toEqual({ day: '2026-12-09', min: 840 });
    expect(kstMoment('not a date')).toBeNull();
  });

  it('turns a Korean day and minute into the UTC instant Asana stores', () => {
    expect(toIso('2026-04-22', 14 * 60)).toBe('2026-04-22T05:00:00.000Z');
    expect(toIso('2026-04-22', 16 * 60)).toBe('2026-04-22T07:00:00.000Z');
    expect(kstMoment(toIso('2026-12-09', 550))).toEqual({ day: '2026-12-09', min: 550 });
  });

  it('moves between days across month and year ends', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDay('nonsense', 1)).toBe('nonsense');
  });

  it('labels a day with its weekday', () => {
    expect(dayLabel('2026-12-09')).toBe('12월 9일 (수)');
    expect(dayLabel('nonsense')).toBe('nonsense');
  });

  it('treats touching ranges as not overlapping', () => {
    expect(overlaps(600, 660, 660, 720)).toBe(false);
    expect(overlaps(600, 661, 660, 720)).toBe(true);
    expect(overlaps(600, 720, 630, 640)).toBe(true);
  });

  it('prefixes the task name with the start and end time', () => {
    expect(taskName(' 주간 회의 ', 840, 960)).toBe('[14:00-16:00] 주간 회의');
  });

  it('takes the time prefix back off, including hand-written variants', () => {
    expect(parseTaskName('[14:00-16:00] 주간 회의')).toEqual({ title: '주간 회의', range: { startMin: 840, endMin: 960 } });
    expect(parseTaskName('[9:30 ~ 10:00]스탠드업')).toEqual({ title: '스탠드업', range: { startMin: 570, endMin: 600 } });
    expect(parseTaskName('그냥 회의')).toEqual({ title: '그냥 회의', range: null });
  });

  it('ignores a prefix whose times make no sense', () => {
    expect(parseTaskName('[16:00-14:00] 거꾸로').range).toBeNull();
    expect(parseTaskName('[10:75-11:00] 이상한 분').range).toBeNull();
    expect(parseTaskName('[16:00-14:00] 거꾸로').title).toBe('거꾸로');
  });

  it('round-trips a generated name', () => {
    expect(parseTaskName(taskName('1:1', 550, 610))).toEqual({ title: '1:1', range: { startMin: 550, endMin: 610 } });
  });
});
