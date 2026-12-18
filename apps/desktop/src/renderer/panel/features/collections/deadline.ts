import { COLLECTION_LIMITS } from '@deeri/shared';
import { restDayOf, type HolidayMap } from '../../../../common/rest-days';
import { kstParts, kstToIso, mondayOf, shiftDate, weekEndOf } from '../weekly-report/week';
import { kstToday } from '../welfare/dates';

/** 취합의 서명 기한 고르기. (순수 계산) 날짜와 시각은 한국 시간이다. */
/** 오늘부터 며칠 뒤까지 고를 수 있는지. 마지막 날은 어느 시각을 골라도 서버의 한도 안이다. */
const DAYS_AHEAD = COLLECTION_LIMITS.deadlineDaysMax - 1;
const LAST_MINUTE = '23:59';
/** 기본 기한의 시각: 오후 5시 */
const DEFAULT_TIME = '17:00';
const WEEK_DAYS = 7;

export interface DeadlinePick {
  date: string;
  time: string;
}
export type DeadlineCheck = { ok: true; deadline: string } | { ok: false; message: string };

const todayOf = (now: number): string => kstToday(new Date(now));

/** 고를 수 있는 날: 오늘부터 */
export function datesFrom(now: number): readonly string[] {
  const today = todayOf(now);
  return Array.from({ length: DAYS_AHEAD + 1 }, (_, index) => shiftDate(today, index));
}

/** 창을 열 때 채워 두는 기한: 정해 둔 기한이 아직 앞이면 그대로, 지났으면 내일 같은 시각(고를 수 없으면 마지막 날 끝) */
export function initialPick(preferredIso: string, dates: readonly string[], now: number): DeadlinePick {
  const preferred = kstParts(preferredIso);
  const isAhead = new Date(preferredIso).getTime() > now;
  if (preferred && isAhead && dates.includes(preferred.date)) return preferred;
  const tomorrow = shiftDate(todayOf(now), 1);
  if (preferred && dates.includes(tomorrow)) return { date: tomorrow, time: preferred.time };
  return { date: dates.at(-1) ?? todayOf(now), time: LAST_MINUTE };
}

export function checkDeadline({ date, time }: DeadlinePick, now: number): DeadlineCheck {
  if (time === '') return { ok: false, message: '시간을 입력해 주세요.' };
  const deadline = kstToIso(date, time);
  return new Date(deadline).getTime() > now ? { ok: true, deadline } : { ok: false, message: '서명 기한은 지금보다 뒤여야 합니다.' };
}

/** 새 취합의 기본 기한: 이번 주에서 쉬지 않는 마지막 날 오후 5시. 이미 지났거나 한 주를 다 쉬면 그다음 주 */
export function weekDeadline(now: number, holidays: HolidayMap): string {
  const friday = weekEndOf(mondayOf(now));
  const weeks = Math.floor(DAYS_AHEAD / WEEK_DAYS);
  const deadlines = Array.from({ length: weeks }, (_, week) => {
    const days = Array.from({ length: WEEK_DAYS - 2 }, (_unused, back) => shiftDate(friday, week * WEEK_DAYS - back));
    const last = days.find((date) => !restDayOf(date, holidays).rest);
    return last === undefined ? null : kstToIso(last, DEFAULT_TIME);
  });
  const ahead = deadlines.find((deadline) => deadline !== null && new Date(deadline).getTime() > now);
  return ahead ?? kstToIso(shiftDate(todayOf(now), 1), DEFAULT_TIME);
}
