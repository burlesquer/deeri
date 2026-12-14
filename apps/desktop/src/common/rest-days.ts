import type { HolidayDto } from '@deeri/shared';

/**
 * 쉬는 날(주말 + 공휴일) 계산. (순수 계산) 날짜는 한국 날짜 'YYYY-MM-DD'.
 * 공휴일 자료가 없어도(서버에 닿지 못했을 때) 주말은 요일만으로 안다.
 */
const SATURDAY = 6;
const SUNDAY = 0;

/** 날짜 -> 공휴일 이름 */
export type HolidayMap = ReadonlyMap<string, string>;
export const NO_HOLIDAYS: HolidayMap = new Map();

export const holidayMapOf = (days: readonly HolidayDto[]): HolidayMap => new Map(days.map((day) => [day.date, day.name]));

export const isWeekend = (date: string): boolean => {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === SUNDAY || weekday === SATURDAY;
};

export interface RestDay {
  /** 토요일, 일요일, 공휴일 가운데 하나다 */
  rest: boolean;
  /** 공휴일이면 그 이름(주말과 겹쳐도). 아니면 null */
  holiday: string | null;
}

export function restDayOf(date: string, holidays: HolidayMap): RestDay {
  const holiday = holidays.get(date) ?? null;
  return { rest: holiday !== null || isWeekend(date), holiday };
}

/** 달력 칸의 읽어 주는 말에 붙인다: '' / ', 쉬는 날' / ', 쉬는 날(성탄절)' */
export function restLabel(day: RestDay): string {
  if (!day.rest) return '';
  return day.holiday ? `, 쉬는 날(${day.holiday})` : ', 쉬는 날';
}

/** 그 달('YYYY-MM')이 들어 있는 해 */
export const yearOfMonth = (month: string): number => Number(month.slice(0, 4));

/** 기간(from ~ to)에 걸친 해들. 날짜가 비었거나 앞뒤가 바뀌었으면 읽을 수 있는 쪽의 해만 */
export function yearsBetween(from: string, to: string): readonly number[] {
  const years = [from, to].map((date) => Number(date.slice(0, 4))).filter((year) => Number.isInteger(year) && year > 0);
  if (years.length === 0) return [];
  const [first, last] = [Math.min(...years), Math.max(...years)];
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}
