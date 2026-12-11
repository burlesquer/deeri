/**
 * 복리후생비의 날짜 계산. (순수 계산)
 * 날짜는 모두 한국 시간(KST) 기준 문자열이다: 날짜 'YYYY-MM-DD', 달 'YYYY-MM'.
 * 조회할 수 있는 범위는 작년 1월 1일 ~ 오늘이고, 그보다 오래된 자료는 서버에 없다.
 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

const pad = (value: number): string => String(value).padStart(2, '0');

export interface Period {
  from: string;
  to: string;
}

/** 지금이 한국 시간으로 며칠인지. 컴퓨터의 시간대와 상관없이 같은 답을 낸다. */
export function kstToday(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 달력에 실제로 있는 날짜인지 (2월 30일 같은 값은 거른다) */
export function isRealDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export const monthOf = (date: string): string => date.slice(0, 7);
export const firstDayOf = (month: string): string => `${month}-01`;

/** 조회할 수 있는 가장 이른 날: 작년 1월 1일 */
export const minDate = (today: string): string => `${Number(today.slice(0, 4)) - 1}-01-01`;
/** 조회할 수 있는 가장 이른 달: 작년 1월 */
export const minMonth = (today: string): string => monthOf(minDate(today));

/** 기간을 따로 고르지 않았을 때: 이번 달 1일 ~ 오늘 */
export const defaultPeriod = (today: string): Period => ({ from: firstDayOf(monthOf(today)), to: today });

/** 날짜를 조회 범위(작년 1월 1일 ~ 오늘) 안으로 끌어온다. 'YYYY-MM-DD' 문자열은 글자 순서가 곧 날짜 순서다. */
export function clampDate(date: string, today: string): string {
  const earliest = minDate(today);
  if (date < earliest) return earliest;
  return date > today ? today : date;
}

export type PeriodResult = { ok: true; period: Period } | { ok: false; message: string };

export const PERIOD_INVALID_MESSAGE = '조회할 날짜를 확인해 주세요.';

/**
 * 입력한 기간을 조회할 수 있는 기간으로 바꾼다:
 * 미래는 오늘로, 작년 1월 1일 이전은 그날로 당기고, 앞뒤가 바뀌었으면 바로잡는다.
 * 날짜가 비었거나 없는 날짜면 조회하지 않는다.
 */
export function normalizePeriod(input: Period, today: string): PeriodResult {
  if (!isRealDate(input.from) || !isRealDate(input.to)) return { ok: false, message: PERIOD_INVALID_MESSAGE };
  const from = clampDate(input.from, today);
  const to = clampDate(input.to, today);
  return { ok: true, period: from <= to ? { from, to } : { from: to, to: from } };
}

/** 달을 delta만큼 옮긴다. (예: '2026-01', -1 → '2025-12') */
export function shiftMonth(month: string, delta: number): string {
  const match = MONTH_PATTERN.exec(month);
  if (!match) return month;
  const index = Number(match[1]) * 12 + (Number(match[2]) - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/** 달을 조회 범위(작년 1월 ~ 이번 달) 안으로 끌어온다. */
export function clampMonth(month: string, today: string): string {
  const earliest = minMonth(today);
  const latest = monthOf(today);
  if (month < earliest) return earliest;
  return month > latest ? latest : month;
}

export const canGoPrevMonth = (month: string, today: string): boolean => month > minMonth(today);
export const canGoNextMonth = (month: string, today: string): boolean => month < monthOf(today);

/** '2026-12' → 12 */
export const monthNumber = (month: string): number => Number(month.slice(5, 7));
/** '2026-12' → '2026년 12월' */
export const monthLabel = (month: string): string => `${month.slice(0, 4)}년 ${monthNumber(month)}월`;
/** '2026-12-09' → '12.09' (목록의 좁은 칸용) */
export const shortDate = (date: string): string => `${date.slice(5, 7)}.${date.slice(8, 10)}`;
/** '2026-12-09' → '2026.12.09' */
export const dottedDate = (date: string): string => date.replaceAll('-', '.');

/** ISO 시각을 한국 시간 '2026.12.09 14:05'로. 해석할 수 없으면 '-' */
export function kstDateTime(iso: string | null): string {
  if (!iso) return '-';
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '-';
  const shifted = new Date(time + KST_OFFSET_MS).toISOString();
  return `${dottedDate(shifted.slice(0, 10))} ${shifted.slice(11, 16)}`;
}

/** ISO 시각을 한국 시간 '2026.12.09'로. 해석할 수 없으면 '-' */
export const kstDate = (iso: string | null): string => kstDateTime(iso).slice(0, 10).trim() || '-';
