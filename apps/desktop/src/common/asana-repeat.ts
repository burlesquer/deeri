import type { AsanaRepeat, AsanaRepeatResult } from './asana';
import { shiftDay } from './asana-time';

/**
 * 매주 반복 예약의 날짜 계산. (순수 계산)
 * 반복은 첫 날부터 몇 주 동안, 고른 요일마다 예약을 하나씩 따로 만든다. 요일은 일요일이 0이다.
 */
const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'] as const;
const DAYS_PER_WEEK = 7;
const DEFAULT_WEEKS = 4;

/** 화면에서 고를 수 있는 요일: 월~금 */
export const PICKABLE_WEEKDAYS = [1, 2, 3, 4, 5] as const;

export const weekdayName = (weekday: number): string => WEEKDAY_NAMES[weekday] ?? '';

/** 'YYYY-MM-DD'의 요일. 해석할 수 없으면 일요일(0)로 본다. */
export function weekdayOf(day: string): number {
  const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay();
  return Number.isNaN(weekday) ? 0 : weekday;
}

/** 월요일부터 세는 순서 */
const mondayFirst = (weekday: number): number => (weekday + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;

const sortedWeekdays = (weekdays: readonly number[]): number[] =>
  [...new Set(weekdays)].sort((a, b) => mondayFirst(a) - mondayFirst(b));

/** 처음 여는 반복: 첫 날의 요일로 4주 */
export const defaultRepeat = (firstDay: string): AsanaRepeat => ({ weekdays: [weekdayOf(firstDay)], weeks: DEFAULT_WEEKS });

/** 요일을 켜고 끈다. 첫 날의 요일은 끌 수 없다. */
export function toggleWeekday(repeat: AsanaRepeat, weekday: number, firstDay: string): AsanaRepeat {
  if (weekday === weekdayOf(firstDay)) return repeat;
  const weekdays = repeat.weekdays.includes(weekday)
    ? repeat.weekdays.filter((value) => value !== weekday)
    : [...repeat.weekdays, weekday];
  return { ...repeat, weekdays: sortedWeekdays(weekdays) };
}

/** 반복이 끝나는 날 */
export const repeatUntil = (firstDay: string, repeat: AsanaRepeat): string =>
  shiftDay(firstDay, repeat.weeks * DAYS_PER_WEEK - 1);

/** 예약할 날짜들. 첫 날부터 weeks주 동안, 고른 요일만 */
export function repeatDays(firstDay: string, repeat: AsanaRepeat): string[] {
  return Array.from({ length: repeat.weeks * DAYS_PER_WEEK }, (_, index) => shiftDay(firstDay, index)).filter((day) =>
    repeat.weekdays.includes(weekdayOf(day)),
  );
}

/** '매주 월·수 · 4주' */
export const repeatSummary = (repeat: AsanaRepeat): string =>
  `매주 ${sortedWeekdays(repeat.weekdays).map(weekdayName).join('·')} · ${repeat.weeks}주`;

/** 반복 예약을 마친 뒤의 안내 */
export function repeatNotice(result: AsanaRepeatResult): string {
  return [
    `${result.created.length}건 예약했습니다.`,
    result.skipped.length > 0 ? `겹치거나 지난 ${result.skipped.length}건은 건너뛰었습니다.` : '',
    result.failed.length > 0 ? `${result.failed.length}건은 예약하지 못했습니다. 내 예약에서 확인해 주세요.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
