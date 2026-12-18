/**
 * 주간보고서의 주와 날짜. (순수 계산) 한국 시간 기준이고, 주는 월요일의 날짜('YYYY-MM-DD')로 가리킨다.
 * 한 주는 월요일부터 일요일까지지만 화면에는 월~금으로 보인다.
 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_IN_WEEK = 7;
const FRIDAY_OFFSET = 4;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

const toDate = (date: string): Date => new Date(`${date}T00:00:00Z`);
export const shiftDate = (date: string, days: number): string =>
  new Date(toDate(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);

/** 그 시각이 들어 있는 주의 월요일 */
export function mondayOf(now: number): string {
  const today = new Date(now + KST_OFFSET_MS);
  const sinceMonday = (today.getUTCDay() + DAYS_IN_WEEK - 1) % DAYS_IN_WEEK;
  return shiftDate(today.toISOString().slice(0, 10), -sinceMonday);
}

export const shiftWeek = (weekStart: string, weeks: number): string => shiftDate(weekStart, weeks * DAYS_IN_WEEK);
/** 그 주의 금요일 */
export const weekEndOf = (weekStart: string): string => shiftDate(weekStart, FRIDAY_OFFSET);
/** 두 주(월요일) 사이가 몇 주인지 */
export const weeksBetween = (from: string, to: string): number =>
  Math.round((toDate(to).getTime() - toDate(from).getTime()) / (DAYS_IN_WEEK * DAY_MS));

const monthDay = (date: string): string => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

/** '12월 18일(금)' */
export const dayLabel = (date: string): string => `${monthDay(date)}(${WEEKDAYS[toDate(date).getUTCDay()]})`;

/** '12월 14일(월) ~ 18일(금)'. 달이 바뀌는 주는 뒤에도 달을 적는다. */
export function weekLabel(weekStart: string): string {
  const end = weekEndOf(weekStart);
  const endLabel = dayLabel(end);
  const sameMonth = weekStart.slice(0, 7) === end.slice(0, 7);
  return `${dayLabel(weekStart)} ~ ${sameMonth ? endLabel.replace(/^\d+월 /, '') : endLabel}`;
}

/** 취합 목록에 적는 기간: '12월 14일 ~ 18일' */
export const weekRangeText = (weekStart: string): string => weekLabel(weekStart).replace(/\([월금]\)/g, '');

/** 보고서에 적는 기간: '2026년 12월 14일 ~ 12월 18일' */
export function fullWeekLabel(weekStart: string): string {
  const end = weekEndOf(weekStart);
  const [startYear, endYear] = [weekStart.slice(0, 4), end.slice(0, 4)];
  return `${startYear}년 ${monthDay(weekStart)} ~ ${startYear === endYear ? '' : `${endYear}년 `}${monthDay(end)}`;
}

/** '이번 주', '지난주', '2주 전' */
export function weekAgoLabel(weekStart: string, thisWeek: string): string {
  const weeks = weeksBetween(weekStart, thisWeek);
  if (weeks <= 0) return '이번 주';
  return weeks === 1 ? '지난주' : `${weeks}주 전`;
}

/** ISO 시각을 한국 시간의 날짜와 시각으로. 해석할 수 없으면 null */
export function kstParts(iso: string): { date: string; time: string } | null {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return null;
  const shifted = new Date(at + KST_OFFSET_MS).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

/** 한국 시간의 날짜와 시각을 ISO 시각으로 */
export const kstToIso = (date: string, time: string): string => new Date(`${date}T${time}:00+09:00`).toISOString();

/** '12월 18일(금) 17:30' */
export function deadlineLabel(iso: string): string {
  const parts = kstParts(iso);
  return parts ? `${dayLabel(parts.date)} ${parts.time}` : '-';
}
