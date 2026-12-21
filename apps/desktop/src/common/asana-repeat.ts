import { REPEAT_LIMITS, type AsanaRepeat } from './asana';
import { shiftDay } from './asana-time';

/**
 * 회의 반복의 날짜 계산과 표기. (순수 계산) 요일은 일요일이 0이다.
 * 반복은 아사나의 「반복으로 설정」 그대로다: 작업은 하나뿐이고, 그 회의가 끝나 완료되면 아사나가 다음 회차를 만든다.
 * 그래서 아직 작업이 없는 앞날의 회차는 여기서 규칙으로 셈한다(아사나가 다음 회차를 잡는 방식을 따른다).
 */
const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'] as const;
const ORDINALS = ['첫째', '둘째', '셋째', '넷째', '마지막'] as const;
const DAYS_PER_WEEK = 7;
const MONTHS_PER_YEAR = 12;
/** 그달의 마지막 그 요일을 가리키는 순번(아사나의 nth_weekday 5) */
export const LAST_NTH = 5;
const DEFAULT_PERIODIC_DAYS = 7;
const DEFAULT_CUSTOM_EVERY = 2;
/** 앞날을 셀 때의 안전선: 석 달 동안 매일 반복해도 이보다 적다. */
const MAX_OCCURRENCES = 400;

/** 화면에서 고를 수 있는 요일: 월~금 */
export const PICKABLE_WEEKDAYS: readonly number[] = [1, 2, 3, 4, 5];

export const weekdayName = (weekday: number): string => WEEKDAY_NAMES[weekday] ?? '';

/** 'YYYY-MM-DD'의 요일. 해석할 수 없으면 일요일(0)로 본다. */
export function weekdayOf(day: string): number {
  const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay();
  return Number.isNaN(weekday) ? 0 : weekday;
}

interface DayParts {
  year: number;
  /** 1~12 */
  month: number;
  date: number;
}

function partsOf(day: string): DayParts {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return { year: 1970, month: 1, date: 1 };
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, date: date.getUTCDate() };
}

const monthLength = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** 그달에 없는 날짜는 그달 마지막 날로 당긴다(31일 → 2월 28일). */
const dayIn = (year: number, month: number, date: number): string =>
  new Date(Date.UTC(year, month - 1, Math.min(date, monthLength(year, month)))).toISOString().slice(0, 10);

function monthsLater(parts: DayParts, months: number): { year: number; month: number } {
  const index = parts.year * MONTHS_PER_YEAR + (parts.month - 1) + months;
  return { year: Math.floor(index / MONTHS_PER_YEAR), month: (index % MONTHS_PER_YEAR) + 1 };
}

/** 그달의 몇째 그 요일. nth가 5(마지막)이거나 그달에 다섯째가 없으면 마지막 그 요일이다. */
function nthWeekdayIn(year: number, month: number, weekday: number, nth: number): string {
  const first = weekdayOf(dayIn(year, month, 1));
  const firstDate = 1 + ((weekday - first + DAYS_PER_WEEK) % DAYS_PER_WEEK);
  const length = monthLength(year, month);
  const wanted = firstDate + (nth - 1) * DAYS_PER_WEEK;
  const date = wanted <= length ? wanted : firstDate + Math.floor((length - firstDate) / DAYS_PER_WEEK) * DAYS_PER_WEEK;
  return dayIn(year, month, date);
}

/** 그 날짜가 그달의 몇째 그 요일인지(1~5). 다섯째는 곧 마지막이다. */
export const nthOf = (day: string): number => Math.min(Math.ceil(partsOf(day).date / DAYS_PER_WEEK), LAST_NTH);

function nextWeekly(day: string, weekdays: readonly number[], every: number): string {
  const today = weekdayOf(day);
  const sorted = [...weekdays].sort((a, b) => a - b);
  const later = sorted.find((weekday) => weekday > today);
  if (later !== undefined) return shiftDay(day, later - today);
  // 이번 주에 남은 요일이 없으면 every주 뒤의 첫 요일로 간다.
  return shiftDay(day, (sorted[0] ?? today) - today + DAYS_PER_WEEK * every);
}

/** 그날의 회의가 끝난 뒤 잡힐 다음 회차의 날짜 */
export function nextRepeatDay(day: string, repeat: AsanaRepeat): string {
  const parts = partsOf(day);
  switch (repeat.type) {
    case 'daily':
      return shiftDay(day, 1);
    case 'weekly':
      return nextWeekly(day, repeat.weekdays, repeat.every);
    case 'monthlyWeekday': {
      const next = monthsLater(parts, repeat.every);
      return nthWeekdayIn(next.year, next.month, repeat.weekday, repeat.nth);
    }
    case 'monthlyDate': {
      const next = monthsLater(parts, repeat.every);
      return dayIn(next.year, next.month, repeat.date);
    }
    case 'yearly':
      return dayIn(parts.year + 1, parts.month, parts.date);
    case 'periodic':
      return shiftDay(day, repeat.days);
  }
}

/** 첫 날 뒤로 잡힐 회차의 날짜들(첫 날은 빼고, until까지). */
export function repeatDaysAfter(firstDay: string, repeat: AsanaRepeat, until: string): readonly string[] {
  const days: string[] = [];
  let day = nextRepeatDay(firstDay, repeat);
  // 「정기적으로」는 회의를 끝낸 날부터 세므로, 그다음 회차부터는 언제일지 알 수 없다: 바로 다음 한 번만 내다본다.
  if (repeat.type === 'periodic') return day <= until && day > firstDay ? [day] : [];
  // 날짜가 앞으로 가지 않으면(읽을 수 없는 날짜) 멈춘다.
  while (day <= until && days.length < MAX_OCCURRENCES && day > (days.at(-1) ?? firstDay)) {
    days.push(day);
    day = nextRepeatDay(day, repeat);
  }
  return days;
}

/** 반복의 앞날을 내다보는 끝: 오늘부터 석 달 뒤 */
export function repeatHorizon(today: string): string {
  const parts = partsOf(today);
  const end = monthsLater(parts, REPEAT_LIMITS.horizonMonths);
  return dayIn(end.year, end.month, parts.date);
}

/** 반복 설정 화면의 탭. Deeri의 「매일」은 월~금이다(아사나에는 매주 월~금으로 저장된다). */
export type RepeatKind = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'periodic' | 'custom';

const isWeekdaysOnly = (weekdays: readonly number[]): boolean =>
  weekdays.length === PICKABLE_WEEKDAYS.length && PICKABLE_WEEKDAYS.every((weekday) => weekdays.includes(weekday));

/** 그 반복을 보여 줄 탭 */
export function repeatKind(repeat: AsanaRepeat): RepeatKind {
  switch (repeat.type) {
    case 'daily':
      return 'daily';
    case 'weekly':
      if (repeat.every !== 1) return 'custom';
      return isWeekdaysOnly(repeat.weekdays) ? 'daily' : 'weekly';
    case 'monthlyWeekday':
      return 'monthly';
    case 'monthlyDate':
      return repeat.every === 1 ? 'monthly' : 'custom';
    case 'yearly':
      return 'yearly';
    case 'periodic':
      return 'periodic';
  }
}

/** 탭을 처음 골랐을 때의 반복: 첫 날에 맞춘다. */
export function defaultRepeat(kind: RepeatKind, firstDay: string): AsanaRepeat {
  const weekday = weekdayOf(firstDay);
  switch (kind) {
    case 'daily':
      // 첫 날이 주말이면 그 요일도 들어간다(첫 날의 요일은 뺄 수 없다).
      return anchorRepeat({ type: 'weekly', weekdays: [...PICKABLE_WEEKDAYS], every: 1 }, firstDay);
    case 'weekly':
      return { type: 'weekly', weekdays: [weekday], every: 1 };
    case 'monthly':
      return { type: 'monthlyWeekday', weekday, nth: nthOf(firstDay), every: 1 };
    case 'yearly':
      return { type: 'yearly' };
    case 'periodic':
      return { type: 'periodic', days: DEFAULT_PERIODIC_DAYS };
    case 'custom':
      return { type: 'weekly', weekdays: [weekday], every: DEFAULT_CUSTOM_EVERY };
  }
}

/** 요일을 켜거나 끈다. 첫 날의 요일은 끌 수 없다. */
export function toggleWeekday(weekdays: readonly number[], weekday: number, firstDay: string): readonly number[] {
  if (!weekdays.includes(weekday)) return [...weekdays, weekday].sort((a, b) => a - b);
  if (weekday === weekdayOf(firstDay)) return weekdays;
  return weekdays.filter((value) => value !== weekday);
}

/** 회의 날짜가 바뀌었을 때: 날짜에 매인 값(요일, 몇째, 날짜)을 새 날짜에 맞춘다. */
export function anchorRepeat(repeat: AsanaRepeat, day: string): AsanaRepeat {
  const weekday = weekdayOf(day);
  switch (repeat.type) {
    case 'weekly': {
      const unique = [...new Set(repeat.weekdays)].sort((a, b) => a - b);
      if (unique.includes(weekday)) return { ...repeat, weekdays: unique };
      const weekdays = unique.length === 1 ? [weekday] : [...unique, weekday].sort((a, b) => a - b);
      return { ...repeat, weekdays };
    }
    case 'monthlyWeekday':
      return { ...repeat, weekday, nth: nthOf(day) };
    case 'monthlyDate':
      return { ...repeat, date: partsOf(day).date };
    default:
      return repeat;
  }
}

/** 같은 규칙인지(요일의 순서는 보지 않는다). */
export function sameRepeat(a: AsanaRepeat | null, b: AsanaRepeat | null): boolean {
  const key = (repeat: AsanaRepeat | null): string =>
    JSON.stringify(repeat?.type === 'weekly' ? { ...repeat, weekdays: [...repeat.weekdays].sort((x, y) => x - y) } : repeat);
  return key(a) === key(b);
}

/** 날짜로 도는 반복은 주말에 걸릴 수 있다. */
export const mayFallOnWeekend = (repeat: AsanaRepeat): boolean =>
  repeat.type === 'daily' || repeat.type === 'monthlyDate' || repeat.type === 'yearly' || repeat.type === 'periodic';

export const ordinalName = (nth: number): string => ORDINALS[nth - 1] ?? '';

const weekdayList = (weekdays: readonly number[]): string =>
  [...weekdays].sort((a, b) => a - b).map(weekdayName).join('·');

/** '매주 월·수', '매월 셋째 월요일', '3개월마다 21일', '끝난 뒤 3일마다'. day는 그 회의의 날짜(매년의 달과 날짜) */
export function repeatLabel(repeat: AsanaRepeat, day: string): string {
  switch (repeat.type) {
    case 'daily':
      return '매일 (주말 포함)';
    case 'weekly':
      if (repeat.every !== 1) return `${repeat.every}주마다 ${weekdayList(repeat.weekdays)}`;
      return isWeekdaysOnly(repeat.weekdays) ? '매일 (월~금)' : `매주 ${weekdayList(repeat.weekdays)}`;
    case 'monthlyWeekday': {
      const which = `${ordinalName(repeat.nth)} ${weekdayName(repeat.weekday)}요일`;
      return repeat.every === 1 ? `매월 ${which}` : `${repeat.every}개월마다 ${which}`;
    }
    case 'monthlyDate':
      return repeat.every === 1 ? `매월 ${repeat.date}일` : `${repeat.every}개월마다 ${repeat.date}일`;
    case 'yearly': {
      const parts = partsOf(day);
      return `매년 ${parts.month}월 ${parts.date}일`;
    }
    case 'periodic':
      return `끝난 뒤 ${repeat.days}일마다`;
  }
}
