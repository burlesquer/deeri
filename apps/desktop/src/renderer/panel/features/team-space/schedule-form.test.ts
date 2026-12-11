import type { ScheduleEntryDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { emptyScheduleForm, scheduleFormFrom, scheduleFormResult } from './schedule-form';

const timedEntry: ScheduleEntryDto = {
  id: 's1',
  userId: 'u1',
  nickname: '바기',
  name: null,
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  title: '외근 · 판교 고객사',
  startDate: '2026-12-10',
  endDate: '2026-12-10',
  allDay: false,
  startTime: '14:00',
  endTime: '18:00',
  createdAt: '2026-12-08T00:00:00.000Z',
  mine: true,
};

describe('emptyScheduleForm', () => {
  it('starts on the chosen day as an all-day entry', () => {
    expect(emptyScheduleForm('2026-12-10')).toEqual({
      title: '',
      startDate: '2026-12-10',
      endDate: '',
      allDay: true,
      startTime: '',
      endTime: '',
    });
  });
});

describe('scheduleFormFrom', () => {
  it('fills the form from an entry, leaving the end day empty for a one-day entry', () => {
    expect(scheduleFormFrom(timedEntry)).toEqual({
      title: '외근 · 판교 고객사',
      startDate: '2026-12-10',
      endDate: '',
      allDay: false,
      startTime: '14:00',
      endTime: '18:00',
    });
    expect(scheduleFormFrom({ ...timedEntry, endDate: '2026-12-11' }).endDate).toBe('2026-12-11');
  });
});

describe('scheduleFormResult', () => {
  it('turns an all-day form into a request without times', () => {
    const result = scheduleFormResult({ ...emptyScheduleForm('2026-12-10'), title: ' 연차 ', startTime: '09:00' });

    expect(result).toEqual({
      ok: true,
      request: { title: '연차', startDate: '2026-12-10', endDate: null, allDay: true, startTime: null, endTime: null },
    });
  });

  it('keeps the times of a timed form and the end day when given', () => {
    const result = scheduleFormResult({ ...scheduleFormFrom(timedEntry), endDate: '2026-12-11' });

    expect(result).toMatchObject({ ok: true, request: { endDate: '2026-12-11', startTime: '14:00', endTime: '18:00' } });
  });

  it('reports each field with the shared messages', () => {
    const result = scheduleFormResult({
      title: '',
      startDate: '2026-12-10',
      endDate: '2026-12-09',
      allDay: false,
      startTime: '',
      endTime: '',
    });

    expect(result).toEqual({
      ok: false,
      errors: {
        title: '내용을 입력해 주세요.',
        endDate: '종료일은 시작일보다 빠를 수 없습니다.',
      },
    });
  });

  it('asks for both times when the entry is not all day', () => {
    const result = scheduleFormResult({ ...emptyScheduleForm('2026-12-10'), title: '외근', allDay: false });

    expect(result).toEqual({
      ok: false,
      errors: { startTime: '시작 시간을 입력해 주세요.', endTime: '종료 시간을 입력해 주세요.' },
    });
  });

  it('wants the end time after the start time on a one-day entry', () => {
    const result = scheduleFormResult({ ...scheduleFormFrom(timedEntry), endTime: '13:00' });

    expect(result).toEqual({ ok: false, errors: { endTime: '종료 시간은 시작 시간보다 늦어야 합니다.' } });
  });

  it('rejects a broken date', () => {
    const result = scheduleFormResult({ ...emptyScheduleForm('2026-02-30'), title: '연차' });

    expect(result).toEqual({ ok: false, errors: { startDate: '날짜를 다시 확인해 주세요.' } });
  });
});
