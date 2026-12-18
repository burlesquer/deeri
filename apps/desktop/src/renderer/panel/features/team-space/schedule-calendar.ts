import type { ScheduleEntryDto } from '@deeri/shared';
import { memberLabel } from '../../../../common/team-info';
import type { DayMark } from '../../../shared/calendar/MonthCalendar';
import { shortDate } from '../welfare/dates';

/**
 * 팀 일정 달력의 내용. (순수 계산) 달력의 틀은 shared/calendar가 그린다.
 * 날짜는 모두 한국 시간(KST) 기준 문자열이다: 날짜 'YYYY-MM-DD', 달 'YYYY-MM'. (복후비 dates.ts와 같은 규칙)
 */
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

/** 달 이동 줄 오른쪽의 요약: 일정 11건 · 새 일정 2건 (새 일정이 없으면 뺀다) */
export function monthSummary(entries: readonly ScheduleEntryDto[], baseline: string | null): string {
  const fresh = entries.filter((entry) => isNewEntry(entry, baseline)).length;
  return fresh > 0 ? `일정 ${entries.length}건 · 새 일정 ${fresh}건` : `일정 ${entries.length}건`;
}

/** 처음 고를 날: 이번 달이면 오늘, 다른 달이면 1일 */
export const initialDay = (month: string, today: string): string => (today.startsWith(month) ? today : `${month}-01`);

/** 그날 칸: 걸친 일정 수와, 그중 새 일정이 있으면 느낌표. 일정이 없으면 null */
export function scheduleMark(entries: readonly ScheduleEntryDto[], date: string, baseline: string | null): DayMark | null {
  const covering = entriesOn(entries, date);
  if (covering.length === 0) return null;
  const hasNew = covering.some((entry) => isNewEntry(entry, baseline));
  return {
    text: `${covering.length}건`,
    label: `일정 ${covering.length}건${hasNew ? ', 새 일정 있음' : ''}`,
    alert: hasNew ? '새 일정' : null,
  };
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
