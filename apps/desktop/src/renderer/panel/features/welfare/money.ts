import { WELFARE_LIMITS } from '@deeri/shared';

/** 금액 표시와 입력. (순수 계산) 금액은 모두 원 단위 정수다. */
const GROUPS = /\B(?=(\d{3})+(?!\d))/g;
const TEN_THOUSAND = 10_000;
/** 달력 칸에 그대로 쓸 수 있는 가장 큰 금액. 이보다 크면 만 단위로 줄인다. */
const COMPACT_FROM = 100_000;

/** 1234 → '1,234' (환불처럼 음수면 '-1,234') */
export function groupDigits(amount: number): string {
  const whole = Math.trunc(amount);
  const digits = String(Math.abs(whole)).replace(GROUPS, ',');
  return whole < 0 ? `-${digits}` : digits;
}

/** 1234 → '1,234원' */
export const formatWon = (amount: number): string => `${groupDigits(amount)}원`;

/** 달력 칸용 줄임: 10만 원 미만은 그대로('12,300'), 그 이상은 만 단위('12.3만', 내림). */
export function compactAmount(amount: number): string {
  if (Math.abs(amount) < COMPACT_FROM) return groupDigits(amount);
  const tenths = Math.trunc((amount / TEN_THOUSAND) * 10) / 10;
  return `${tenths}만`;
}

/** 입력칸의 글자를 금액으로. 쉼표·공백·'원'은 무시한다. 숫자가 아니거나 범위를 벗어나면 null */
export function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[,\s원]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  return Number.isSafeInteger(amount) && amount <= WELFARE_LIMITS.amountMax ? amount : null;
}

/**
 * 전월 잔액처럼 음수도 되는 금액. 맨 앞의 '-'(또는 유니코드 빼기 '−')만 부호로 읽고 나머지는 parseAmount와 같다.
 * 한도는 양쪽이 같다. '-0'은 0이다.
 */
export function parseSignedAmount(raw: string): number | null {
  const trimmed = raw.trim();
  const negative = /^[-−]/.test(trimmed);
  const amount = parseAmount(negative ? trimmed.slice(1) : trimmed);
  if (amount === null) return null;
  return negative && amount !== 0 ? -amount : amount;
}

/** 입력칸에 넣어 둘 글자. 아직 기입하지 않은 값(null)은 빈칸 */
export const amountInputText = (amount: number | null): string => (amount === null ? '' : groupDigits(amount));

export const AMOUNT_INVALID_MESSAGE = `0원부터 ${groupDigits(WELFARE_LIMITS.amountMax)}원까지 숫자로 입력해 주세요.`;
export const SIGNED_AMOUNT_INVALID_MESSAGE = `${groupDigits(-WELFARE_LIMITS.amountMax)}원부터 ${groupDigits(WELFARE_LIMITS.amountMax)}원까지 숫자로 입력해 주세요.`;

/** 진행 막대에 칠할 칸 수: percent(0~100 밖이면 잘라 낸다)를 cells칸으로 나눈다. 조금이라도 썼으면 한 칸은 칠한다. */
export function filledCells(percent: number, cells: number): number {
  const bounded = Math.min(Math.max(percent, 0), 100);
  if (bounded <= 0) return 0;
  return Math.max(1, Math.round((bounded / 100) * cells));
}
