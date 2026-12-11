import { addMonths, dayOf, daysInMonth, monthOf } from '../../src/features/welfare/dates.js';
import { MOCK_MERCHANTS } from './plan.js';

/** 목업 DB에 넣을 결제내역 한 건 (승인번호는 넣을 때 새로 붙인다) */
export interface MockItem {
  /** YYYY-MM-DD */
  date: string;
  merchant: string;
  amount: number;
  category: string | null;
}

/** 목업이 채우는 달: 이번 달, 지난달, 지지난달 */
export interface MockMonths {
  current: string;
  previous: string;
  beforePrevious: string;
}

export function mockMonthsOf(todayDate: string): MockMonths {
  const current = monthOf(todayDate);
  return { current, previous: addMonths(current, -1), beforePrevious: addMonths(current, -2) };
}

const AMOUNT_UNIT = 100;
const MIN_AMOUNT_UNITS = 35;
const AMOUNT_RANGE_UNITS = 115;

/** 씨앗이 같으면 항상 같은 수열을 내는 난수기(mulberry32) */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** 그 달에 쓸 수 있는 마지막 날: 이번 달이면 오늘, 지난 달이면 말일 */
export function lastUsableDay(month: string, todayDate: string): number {
  return month === monthOf(todayDate) ? dayOf(todayDate) : daysInMonth(month);
}

/** 지어낸 내역 count건을 그 달의 1일 ~ 쓸 수 있는 마지막 날에 흩어 놓는다. */
export function syntheticItems(month: string, todayDate: string, count: number, seed: number): MockItem[] {
  const random = createRandom(seed);
  const lastDay = lastUsableDay(month, todayDate);
  return Array.from({ length: count }, () => {
    const merchant = MOCK_MERCHANTS[Math.floor(random() * MOCK_MERCHANTS.length)];
    return {
      date: `${month}-${pad(1 + Math.floor(random() * lastDay))}`,
      merchant: merchant?.name ?? '가게',
      amount: (MIN_AMOUNT_UNITS + Math.floor(random() * AMOUNT_RANGE_UNITS)) * AMOUNT_UNIT,
      category: merchant?.category ?? null,
    };
  });
}

/** 최신순 (서버 목록과 같은 순서로 맞춰 둔다) */
export function newestFirst(items: readonly MockItem[]): MockItem[] {
  return [...items].sort((a, b) => b.date.localeCompare(a.date));
}
