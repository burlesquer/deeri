import type { ScheduleEntryDto } from '@deeri/shared';
import { NO_HOLIDAYS, restDayOf, restLabel, type HolidayMap, type RestDay } from '../../../../common/rest-days';
import { memberLabel } from '../../../../common/team-info';
import { monthWeeks, WEEKDAY_LABELS } from '../welfare/calendar';
import { shortDate } from '../welfare/dates';

/**
 * 팀 일정 달력의 계산. (순수 계산)
 * 날짜는 모두 한국 시간(KST) 기준 문자열이다: 날짜 'YYYY-MM-DD', 달 'YYYY-MM'. (복후비 dates.ts와 같은 규칙)
 */
const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * 새 일정: 남이 올렸고, 기준 시각(화면을 열 때 받은 seenAt) 뒤에 만들어졌다.
 * 기준을 아직 받지 못했으면 아무것도 새것으로 보지 않는다.
 */
export function isNewEntry(entry: Pick<ScheduleEntryDto, 'mine' | 'createdAt'>, baseline: string | null): boolean {
  if (entry.mine || baseline === null) return false;
  return Date.parse(entry.createdAt) > Date.parse(baseline);
}

/** 그날에 걸친 일정(여러 날 일정은 끝 날까지 날마다). 서버가 준 순서를 그대로 둔다. */
export const entriesOn = (entries: readonly ScheduleEntryDto[], date: string): readonly ScheduleEntryDto[] =>
  entries.filter((entry) => entry.startDate <= date && date <= entry.endDate);

export interface ScheduleCell {
  day: number;
  date: string;
  /** 그날에 걸친 일정 수 */
  count: number;
  /** 그중 새 일정이 있다 */
  hasNew: boolean;
  isToday: boolean;
  /** 쉬는 날(주말·공휴일)인지와 공휴일 이름 */
  rest: RestDay;
}

/**
 * 화면에 그릴 달력: 주별로, 빈칸은 null. 모든 날(지난날, 앞날 모두)을 고를 수 있다.
 * 공휴일 자료(holidays)가 없어도 주말은 쉬는 날로 표시된다.
 */
export function scheduleCells(
  month: string,
  entries: readonly ScheduleEntryDto[],
  today: string,
  baseline: string | null,
  holidays: HolidayMap = NO_HOLIDAYS,
): readonly (readonly (ScheduleCell | null)[])[] {
  return monthWeeks(month).map((week) =>
    week.map((day) => {
      if (day === null) return null;
      const date = `${month}-${pad(day)}`;
      const covering = entriesOn(entries, date);
      return {
        day,
        date,
        count: covering.length,
        hasNew: covering.some((entry) => isNewEntry(entry, baseline)),
        isToday: date === today,
        rest: restDayOf(date, holidays),
      };
    }),
  );
}

/** 달 이동 줄 오른쪽의 요약: 일정 11건 · 새 일정 2건 (새 일정이 없으면 뺀다) */
export function monthSummary(entries: readonly ScheduleEntryDto[], baseline: string | null): string {
  const fresh = entries.filter((entry) => isNewEntry(entry, baseline)).length;
  return fresh > 0 ? `일정 ${entries.length}건 · 새 일정 ${fresh}건` : `일정 ${entries.length}건`;
}

/** 처음 고를 날: 이번 달이면 오늘, 다른 달이면 1일 */
export const initialDay = (month: string, today: string): string => (today.startsWith(month) ? today : `${month}-01`);

/** 달력 칸을 읽어 주는 말: 10일 오늘, 쉬는 날(성탄절), 일정 3건, 새 일정 있음 */
export function cellLabel(cell: ScheduleCell): string {
  return [
    `${cell.day}일${cell.isToday ? ' 오늘' : ''}`,
    restLabel(cell.rest),
    cell.count > 0 ? `, 일정 ${cell.count}건` : '',
    cell.hasNew ? ', 새 일정 있음' : '',
  ].join('');
}

/** 고른 날의 목록 제목: 12월 10일 (목) · 3건. 공휴일이면 날짜 뒤에 이름: 12월 25일 (금) · 성탄절 · 1건 */
export function dayHeading(date: string, count: number, holiday: string | null = null): string {
  const weekday = WEEKDAY_LABELS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const day = `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일 (${weekday})`;
  return [day, holiday, `${count}건`].filter(Boolean).join(' · ');
}

/** 일정의 때: 종일 / 종일 · 12.10 ~ 12.11 / 14:00 ~ 18:00 / 12.10 14:00 ~ 12.11 18:00 */
export function entryMeta(entry: ScheduleEntryDto): string {
  const oneDay = entry.startDate === entry.endDate;
  if (entry.allDay) return oneDay ? '종일' : `종일 · ${shortDate(entry.startDate)} ~ ${shortDate(entry.endDate)}`;
  const start = entry.startTime ?? '';
  const end = entry.endTime ?? '';
  return oneDay ? `${start} ~ ${end}` : `${shortDate(entry.startDate)} ${start} ~ ${shortDate(entry.endDate)} ${end}`;
}

/** 누구의 일정인지: 닉네임 (이름) */
export const entryWho = (entry: ScheduleEntryDto): string => memberLabel(entry);
