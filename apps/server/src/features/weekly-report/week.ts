import { DAY_MS, MINUTE_MS } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import { isRealDate, startOfDay, today } from '../welfare/dates.js';

/** 주는 그 주 월요일의 날짜(KST, 'YYYY-MM-DD')로 가리킨다. 같은 형식이라 문자열 비교가 곧 시간 순서다. */

export const DAYS_PER_WEEK = 7;
/** 화면과 엑셀에 보이는 한 주의 끝(금요일)까지의 날 수 */
const MONDAY_TO_FRIDAY = 4;
const KST_SUFFIX = 'T00:00:00+09:00';

/** 그 날짜가 시작된 때(00:00 KST)의 epoch ms */
export const dateStart = (date: string): number => Date.parse(`${date}${KST_SUFFIX}`);

export const addDays = (date: string, days: number): string => today(dateStart(date) + days * DAY_MS);

/** 1(월) ~ 7(일) */
const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay() || DAYS_PER_WEEK;

export function currentWeek(epochMs: number): string {
  const date = today(startOfDay(epochMs));
  return addDays(date, 1 - weekdayOf(date));
}

export const weekEndOf = (weekStart: string): string => addDays(weekStart, MONDAY_TO_FRIDAY);
export const nextWeekOf = (weekStart: string): string => addDays(weekStart, DAYS_PER_WEEK);
export const previousWeekOf = (weekStart: string): string => addDays(weekStart, -DAYS_PER_WEEK);
/** 그 주가 끝나는 때: 다음 월요일 0시 */
export const weekCloseOf = (weekStart: string): number => dateStart(nextWeekOf(weekStart));

const DEADLINE_DAY = 5;
const DEADLINE_TIME = '17:00';

/** 그 주의 요일(1~7)과 시각('HH:MM')을 epoch ms로 */
export function momentOf(weekStart: string, day: number, time: string): number {
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return dateStart(weekStart) + (day - 1) * DAY_MS + minutes * MINUTE_MS;
}

/** 그 주의 기본 기한: 금요일 17:00. 공휴일이면 그 앞의 공휴일이 아닌 날. 월~금이 모두 공휴일이면 금요일 그대로 */
export function deadlineOf(weekStart: string, isHoliday: (date: string) => boolean): number {
  const fromFriday = Array.from({ length: DEADLINE_DAY }, (_, index) => DEADLINE_DAY - index);
  const open = fromFriday.find((day) => !isHoliday(addDays(weekStart, day - 1))) ?? DEADLINE_DAY;
  return momentOf(weekStart, open, DEADLINE_TIME);
}

/** 요청이 가리키는 주. 생략하면 이번 주. 월요일이 아니거나 아직 오지 않은 주면 VALIDATION */
export function resolveWeek(epochMs: number, requested: string | undefined): string {
  const current = currentWeek(epochMs);
  if (requested === undefined) return current;
  if (!isRealDate(requested) || Number.isNaN(dateStart(requested)) || weekdayOf(requested) !== 1 || requested > current) {
    throw new AppError('VALIDATION', '주를 다시 골라 주세요.');
  }
  return requested;
}
