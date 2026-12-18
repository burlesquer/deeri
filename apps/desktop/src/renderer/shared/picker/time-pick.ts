/** 오전·오후를 먼저 고르고 시와 분을 고르기. (순수 계산) 시각은 'HH:MM'(24시간) 문자열이다. */
const HALF_DAY = 12;
const HOURS = 24;
const MINUTES = 60;
const MINUTE_STEP = 5;

const pad = (value: number): string => String(value).padStart(2, '0');
const toTime = (hour: number, minute: number): string => `${pad(hour)}:${pad(minute)}`;

export interface TimeCell {
  label: string;
  /** 이 칸을 고르면 되는 시각 전체 */
  value: string;
  selected: boolean;
}

export interface TimeCells {
  halves: readonly TimeCell[];
  hours: readonly TimeCell[];
  minutes: readonly TimeCell[];
}

/** 값이 비었으면 fallback을 바탕으로 하고, 아무 칸도 고른 것으로 보이지 않는다. */
export function timeCells(value: string, fallback: string): TimeCells {
  const base = value || fallback;
  const [hour, minute] = [Number(base.slice(0, 2)), Number(base.slice(3, 5))];
  const half = Math.floor(hour / HALF_DAY);
  const cell = (label: string, time: string, isCurrent: boolean): TimeCell => ({ label, value: time, selected: value !== '' && isCurrent });
  return {
    halves: ['오전', '오후'].map((label, index) => cell(label, toTime((hour % HALF_DAY) + index * HALF_DAY, minute), index === half)),
    hours: Array.from({ length: HALF_DAY }, (_, index) =>
      cell(String(index || HALF_DAY), toTime(index + half * HALF_DAY, minute), index === hour % HALF_DAY),
    ),
    minutes: Array.from({ length: MINUTES / MINUTE_STEP }, (_, index) =>
      cell(pad(index * MINUTE_STEP), toTime(hour, index * MINUTE_STEP), index * MINUTE_STEP === minute),
    ),
  };
}

/** 이어 쓴 숫자를 시와 분으로 나눈다: 1730, 930, 17 */
const splitDigits = (digits: string): readonly string[] =>
  digits.length === 3 || digits.length === 4 ? [digits.slice(0, -2), digits.slice(-2)] : [digits];

/** 직접 적은 시각을 읽는다: 17:30, 1730, 17, 오후 5시 30분. 읽을 수 없으면 null */
export function parseTimeText(text: string): string | null {
  const found = text.match(/\d+/g) ?? [];
  const parts = (found.length === 1 ? splitDigits(found[0]) : found).map(Number);
  if (parts.length === 0 || parts.length > 2) return null;
  const [written = 0, minute = 0] = parts;
  const hour = /오[전후]/.test(text) && written <= HALF_DAY ? (written % HALF_DAY) + (text.includes('오후') ? HALF_DAY : 0) : written;
  return hour < HOURS && minute < MINUTES ? toTime(hour, minute) : null;
}
