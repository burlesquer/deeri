import { AppError } from '../../lib/errors.js';

/**
 * 복리후생비의 날짜는 모두 한국 시간(KST, UTC+9, 서머타임 없음) 기준 문자열이다.
 * 날짜 'YYYY-MM-DD', 달 'YYYY-MM'. 같은 형식끼리는 문자열 비교가 곧 시간 순서다.
 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS_PER_YEAR = 12;

const pad = (value: number): string => String(value).padStart(2, '0');

/** epoch ms를 KST 달력으로 읽기 위해 9시간 밀어 둔 Date (UTC 접근자로만 읽는다) */
const kst = (epochMs: number): Date => new Date(epochMs + KST_OFFSET_MS);

export interface KstTime {
  date: string;
  hour: number;
  minute: number;
}

export function kstTime(epochMs: number): KstTime {
  const shifted = kst(epochMs);
  return {
    date: shifted.toISOString().slice(0, 10),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** 그 시각이 속한 KST 날짜가 시작된 때(00:00 KST)의 epoch ms */
export function startOfDay(epochMs: number): number {
  const shifted = epochMs + KST_OFFSET_MS;
  return shifted - (((shifted % DAY_MS) + DAY_MS) % DAY_MS) - KST_OFFSET_MS;
}

/** 그 달 1일 00:00 KST의 epoch ms */
export function monthStart(month: string): number {
  return Date.UTC(yearOf(month), monthNumberOf(month) - 1, 1) - KST_OFFSET_MS;
}

export function today(epochMs: number): string {
  return kstTime(epochMs).date;
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function currentMonth(epochMs: number): string {
  return monthOf(today(epochMs));
}

export function yearOf(monthOrDate: string): number {
  return Number(monthOrDate.slice(0, 4));
}

/** 1~12 */
export function monthNumberOf(monthOrDate: string): number {
  return Number(monthOrDate.slice(5, 7));
}

export function dayOf(date: string): number {
  return Number(date.slice(8, 10));
}

export function firstDay(month: string): string {
  return `${month}-01`;
}

export function daysInMonth(month: string): number {
  return new Date(Date.UTC(yearOf(month), monthNumberOf(month), 0)).getUTCDate();
}

export function lastDay(month: string): string {
  return `${month}-${pad(daysInMonth(month))}`;
}

export function addMonths(month: string, delta: number): string {
  const index = yearOf(month) * MONTHS_PER_YEAR + (monthNumberOf(month) - 1) + delta;
  return `${Math.floor(index / MONTHS_PER_YEAR)}-${pad((index % MONTHS_PER_YEAR) + 1)}`;
}

/** from부터 to까지의 달(양 끝 포함). from이 더 뒤면 빈 배열. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let month = from; month <= to; month = addMonths(month, 1)) months.push(month);
  return months;
}

/** 조회할 수 있는 가장 이른 날: 작년 1월 1일 */
export function minAllowedDate(epochMs: number): string {
  return `${yearOf(today(epochMs)) - 1}-01-01`;
}

/** 조회할 수 있는 가장 이른 달: 작년 1월 */
export function minAllowedMonth(epochMs: number): string {
  return monthOf(minAllowedDate(epochMs));
}

/** 달력에 실제로 있는 날짜인지 (형식은 스키마가 이미 확인했다). 예: 2월 30일은 거짓 */
export function isRealDate(date: string): boolean {
  return dayOf(date) <= daysInMonth(monthOf(date));
}

/** 'YYYY-MM-DD' -> 'YYYY.MM.DD' */
export function dotted(date: string): string {
  return date.replaceAll('-', '.');
}

export interface DateRange {
  from: string;
  to: string;
}

/**
 * 결제내역 조회 기간을 정한다. to를 생략하면 오늘, from을 생략하면 to가 속한 달의 1일.
 * 작년 1월 1일 이전·미래·없는 날짜·뒤집힌 기간은 VALIDATION.
 */
export function resolveRange(epochMs: number, query: Partial<DateRange>): DateRange {
  const to = query.to ?? today(epochMs);
  const from = query.from ?? firstDay(monthOf(to));
  if (!isRealDate(from) || !isRealDate(to)) {
    throw new AppError('VALIDATION', '없는 날짜입니다.');
  }
  if (from > to) throw new AppError('VALIDATION', '시작일이 종료일보다 늦습니다.');
  if (from < minAllowedDate(epochMs) || to > today(epochMs)) {
    throw new AppError('VALIDATION', '작년 1월 1일부터 오늘까지만 조회할 수 있습니다.');
  }
  return { from, to };
}

/** 달이 조회 범위(작년 1월 ~ 이번 달) 안인지 확인한다. 벗어나면 VALIDATION. */
export function assertMonthAllowed(epochMs: number, month: string): void {
  if (month < minAllowedMonth(epochMs) || month > currentMonth(epochMs)) {
    throw new AppError('VALIDATION', '작년 1월부터 이번 달까지만 조회할 수 있습니다.');
  }
}

export interface MonthPaging {
  hasPrev: boolean;
  hasNext: boolean;
}

export function monthPaging(epochMs: number, month: string): MonthPaging {
  return { hasPrev: month > minAllowedMonth(epochMs), hasNext: month < currentMonth(epochMs) };
}
