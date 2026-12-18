import type { HolidayMap } from '../../../common/rest-days';
import { monthCells, WEEKDAY_LABELS, type MonthCell } from '../calendar/month-grid';

/**
 * 한 달 달력에서 날짜 고르기. (순수 계산)
 * 날짜는 'YYYY-MM-DD' 문자열이라 글자 순서가 곧 날짜 순서다.
 */
export interface DateRange {
  min?: string | undefined;
  max?: string | undefined;
}

const MONTHS_IN_YEAR = 12;
const CENTURY = 2000;
/** 여섯 주 */
const CELL_COUNT = 42;
const pad = (value: number): string => String(value).padStart(2, '0');
const yearOf = (date: string): number => Number(date.slice(0, 4));
const monthOf = (date: string): number => Number(date.slice(5, 7));
const dayOf = (date: string): number => Number(date.slice(8, 10));
const weekdayOf = (date: string): string => WEEKDAY_LABELS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? '';

const clamp = (date: string, { min, max }: DateRange): string => {
  if (min && date < min) return min;
  return max && date > max ? max : date;
};
const inRange = (date: string, range: DateRange): boolean => clamp(date, range) === date;

/** 그 해, 그 달의 마지막 날짜 숫자. month는 1부터 */
const lastDay = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** 달('YYYY-MM')을 delta만큼 옮긴다. */
export function shiftMonth(month: string, delta: number): string {
  const index = yearOf(month) * MONTHS_IN_YEAR + monthOf(month) - 1 + delta;
  return `${Math.floor(index / MONTHS_IN_YEAR)}-${pad((index % MONTHS_IN_YEAR) + 1)}`;
}

/** 옮긴 달에 고를 수 있는 날이 하루라도 있는지 */
export function canShiftMonth(month: string, delta: -1 | 1, { min, max }: DateRange): boolean {
  const next = shiftMonth(month, delta);
  return (!min || next >= min.slice(0, 7)) && (!max || next <= max.slice(0, 7));
}

/** 달력을 펼칠 때 처음 보일 날 */
export const startDate = (value: string, fallback: string, range: DateRange): string => clamp(value || fallback, range);

export interface PickDay extends MonthCell {
  /** 고를 수 없는 날 */
  locked: boolean;
}

export interface PickDaysInput {
  month: string;
  today: string;
  holidays: HolidayMap;
  range: DateRange;
}

/** 달력의 칸들. 달에 속하지 않는 칸은 null. 달을 넘겨도 창 높이가 바뀌지 않게 늘 여섯 주를 채운다. */
export function pickDays({ month, today, holidays, range }: PickDaysInput): readonly (PickDay | null)[] {
  const days = monthCells(month, today, holidays)
    .flat()
    .map((cell) => cell && { ...cell, locked: !inRange(cell.date, range) });
  return Array.from({ length: CELL_COUNT }, (_, index) => days[index] ?? null);
}

/** 칸에 보이는 날짜: '12월 18일(금)'. 올해가 아니면 칸이 좁으므로 '2027.1.5(화)' */
export function dateText(date: string, today: string): string {
  if (date === '') return '';
  const weekday = `(${weekdayOf(date)})`;
  return yearOf(date) === yearOf(today)
    ? `${monthOf(date)}월 ${dayOf(date)}일${weekday}`
    : `${yearOf(date)}.${monthOf(date)}.${dayOf(date)}${weekday}`;
}

/** 실제로 있고 고를 수 있는 날이면 'YYYY-MM-DD', 아니면 null */
function toDate(year: number, month: number, day: number, range: DateRange): string | null {
  if (month < 1 || month > MONTHS_IN_YEAR || day < 1 || day > lastDay(year, month)) return null;
  const date = `${year}-${pad(month)}-${pad(day)}`;
  return inRange(date, range) ? date : null;
}

/** 이어 쓴 숫자를 나눈다: 20261222, 261222, 1222 */
function splitDigits(digits: string): readonly string[] {
  if (digits.length === 8) return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6)];
  if (digits.length === 6) return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)];
  if (digits.length === 3 || digits.length === 4) return [digits.slice(0, -2), digits.slice(-2)];
  return [digits];
}

const distance = (a: string, b: string): number => Math.abs(Date.parse(a) - Date.parse(b));
const nearest = (dates: readonly (string | null)[], base: string): string | null =>
  dates.reduce((best, date) => (date && (!best || distance(date, base) < distance(best, base)) ? date : best), null);

/**
 * 직접 적은 날짜를 읽는다. 읽을 수 없거나 고를 수 없는 날이면 null.
 * 해를 적지 않으면 지금 칸의 날짜(base)에서 가장 가까운 해, 날만 적으면 그 달(안 되면 앞뒤 달)로 본다.
 */
export function parseDateText(text: string, base: string, range: DateRange): string | null {
  const found = text.match(/\d+/g) ?? [];
  const parts = (found.length === 1 ? splitDigits(found[0]) : found).map(Number);
  const [first = 0, second = 0, third = 0] = parts;
  if (parts.length === 3) return toDate(first < 100 ? CENTURY + first : first, second, third, range);
  if (parts.length === 2) return nearest([-1, 0, 1].map((shift) => toDate(yearOf(base) + shift, first, second, range)), base);
  if (parts.length !== 1) return null;
  const inMonth = (delta: number): string | null => {
    const month = shiftMonth(base.slice(0, 7), delta);
    return toDate(yearOf(month), monthOf(month), first, range);
  };
  return inMonth(0) ?? nearest([inMonth(-1), inMonth(1)], base);
}
