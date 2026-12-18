import type { ScheduleEntryDto } from '@deeri/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { leaveMark } from '../../panel/features/mailplug/leave-view';
import { scheduleMark } from '../../panel/features/team-space/schedule-calendar';
import { spendMark } from '../../panel/features/welfare/calendar';
import { MonthCalendar, type MonthCalendarProps } from './MonthCalendar';
import { CAL_DAY_HEIGHT_PX } from './month-grid';

const DAY = '2026-12-09';
const HOLIDAYS = new Map([['2026-12-25', '성탄절']]);

const render = (patch: Partial<MonthCalendarProps> = {}): string =>
  renderToStaticMarkup(
    createElement(MonthCalendar, {
      month: '2026-12',
      today: '2026-12-16',
      holidays: HOLIDAYS,
      selected: null,
      onSelect: () => undefined,
      markOf: () => null,
      ...patch,
    }),
  );
const marksIn = (html: string): string[] =>
  [...html.matchAll(/class="cal-day-mark"[^>]*>(.*?)<\/span><\/button>/g)].map((found) => found[1] ?? '');

describe('MonthCalendar', () => {
  it('draws only the calendar itself when the screen gives it nothing', () => {
    const html = render();

    expect(marksIn(html)).toEqual([]);
    expect(html).toContain('aria-label="16일 오늘"');
    expect(html).toContain('aria-label="25일, 쉬는 날(성탄절)"');
    expect(html.match(/<span>오늘<\/span>/g)).toHaveLength(1);
  });

  it('locks the days to come only for the screen that asks for it', () => {
    expect(render().match(/disabled=""/g)).toBeNull();
    expect(render({ lockFuture: true }).match(/disabled=""/g)).toHaveLength(15);
  });

  it('presses only the selected day', () => {
    expect(render({ selected: DAY }).match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it('draws the corner mark, the alert and the rest days', () => {
    const corner = (mine: 'approve' | 'wait'): string =>
      render({ markOf: (date) => leaveMark(date === DAY ? { count: 1, mine } : null) });

    expect(corner('approve').match(/data-corner="filled"/g)).toHaveLength(1);
    expect(corner('wait').match(/data-corner="dashed"/g)).toHaveLength(1);
    expect(render({ markOf: (date) => (date === DAY ? { text: '1건', label: '일정 1건', alert: '새 일정' } : null) })).toContain('새 일정');
    // 2026년 12월: 토·일 8일과 성탄절(금)
    expect(render().match(/data-rest="true"/g)).toHaveLength(9);
  });

  it('takes the cell height from the constant the screens budget with', () => {
    expect(render()).toContain(`--cal-day-height:${CAL_DAY_HEIGHT_PX}px`);
  });
});

describe('each screen shows its own content only', () => {
  const entry: ScheduleEntryDto = {
    id: 's1',
    userId: 'u2',
    nickname: '혁이',
    name: null,
    character: { body: 0, hat: 0, face: 0, neck: 0 },
    title: '회의',
    startDate: DAY,
    endDate: DAY,
    allDay: true,
    startTime: null,
    endTime: null,
    createdAt: '2026-12-08T00:00:00.000Z',
    mine: false,
  };
  const welfare = render({ markOf: (date) => spendMark(date === DAY ? 12300 : null) });
  const leave = render({ markOf: (date) => leaveMark(date === DAY ? { count: 2, mine: 'approve' } : null) });
  const schedule = render({ markOf: (date) => scheduleMark([entry], date, null) });

  it('welfare has amounts, leave has people, the schedule has entries', () => {
    expect(marksIn(welfare)).toEqual(['12,300']);
    expect(marksIn(leave)).toEqual(['2명']);
    expect(marksIn(schedule)).toEqual(['1건']);
  });

  it('keeps nothing of one screen in another, whatever was drawn before', () => {
    expect(welfare).not.toMatch(/휴가|일정|\d명|\d건/);
    expect(leave).not.toMatch(/사용|일정|12,300|\d건/);
    expect(schedule).not.toMatch(/사용|휴가|12,300|\d명/);
  });
});
