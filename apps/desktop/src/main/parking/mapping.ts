import { PARKING_LIMITS, type ParkingCouponDto } from '@deeri/shared';
import type { ParkingCar } from '../../common/parking';

/** 아이파킹 화면과 응답에서 읽은 것을 우리 모양으로 바꾼다. (순수 함수) */
const IPARKING_HOST = 'members.iparking.co.kr';
const SIGNED_IN_PATH = /^\/html\/(?!login\.html)[\w-]+\.html$/;
/** 응답의 TF 값: 입력한 4자리와 정확히 같으면 'T', 아이파킹이 덧붙인 비슷한 번호면 'F' */
const EXACT_FLAG = 'T';
export const SUCCESS_CODE = '0000';

/** 로그인을 지나 아이파킹 안쪽 화면에 와 있는 주소인지 */
export function isIparkingSignedInUrl(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  return url.hostname === IPARKING_HOST && SIGNED_IN_PATH.test(url.pathname);
}

/** 아이파킹의 로그인 화면(로그인을 지나지 못한 주소)인지. 다른 곳이나 오류 화면이면 false */
export function isIparkingLoginUrl(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  return url.hostname === IPARKING_HOST && !SIGNED_IN_PATH.test(url.pathname);
}

/** 주소의 # 뒤만 다른지: 그런 주소로 가면 화면이 새로 열리지 않는다. */
export const isSameDocument = (from: string, to: string): boolean => from.split('#')[0] === to.split('#')[0];

/** 아이파킹이 로그인을 받아 주지 않았다는 응답 코드: 없는 아이디, 틀린 아이디·비밀번호, 없는 사용자, 틀린 비밀번호 */
const LOGIN_REJECTED_CODES: readonly string[] = ['2001', '2002', '2041', '2042'];

/** 로그인 응답이 '이 아이디와 비밀번호로는 안 된다'는 뜻인지. 서버 오류나 모르는 응답이면 false */
export function isLoginRejected(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false;
  const { result, code } = body as { result?: unknown; code?: unknown };
  const answer = result || code;
  return typeof answer === 'string' && LOGIN_REJECTED_CODES.includes(answer);
}

/** "32", "1,234" → 숫자. "무제한"처럼 숫자가 아니면 null */
export function parseCount(text: string): number | null {
  const digits = text.replace(/,/g, '').trim();
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

/** 홈 화면의 할인권 카드 하나에서 읽은 글자들 */
export interface RawCoupon {
  key: string | null;
  name: string;
  remaining: string | null;
  usedToday: string | null;
}

/** 카드들을 할인권 목록으로 바꾼다. 키나 수량 칸이 없는 카드가 있으면 화면이 바뀐 것이다: null */
export function toCoupons(raw: readonly RawCoupon[]): ParkingCouponDto[] | null {
  const coupons: ParkingCouponDto[] = [];
  for (const card of raw.slice(0, PARKING_LIMITS.couponsMax)) {
    const name = card.name.trim().slice(0, PARKING_LIMITS.couponNameMax);
    if (!card.key || !name || card.remaining === null || card.usedToday === null) return null;
    coupons.push({ key: card.key, name, remaining: parseCount(card.remaining), usedToday: parseCount(card.usedToday) });
  }
  return coupons;
}

interface ApiEnvelope {
  result?: unknown;
  resultMessage?: unknown;
  resultData?: unknown;
}

export const asEnvelope = (body: unknown): ApiEnvelope => (typeof body === 'object' && body !== null ? (body as ApiEnvelope) : {});

/** 아이파킹이 실패 이유로 준 글. 없으면 null */
export function failureMessage(body: unknown): string | null {
  const { resultMessage } = asEnvelope(body);
  return typeof resultMessage === 'string' && resultMessage.trim() ? resultMessage.replace(/\s+/g, ' ').trim() : null;
}

/** 성공한 응답의 목록. 실패했거나 모양이 다르면 null */
export function resultList(body: unknown): readonly Record<string, unknown>[] | null {
  const { result, resultData } = asEnvelope(body);
  if (result !== SUCCESS_CODE || !Array.isArray(resultData)) return null;
  return resultData.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
}

/**
 * 차량 검색 응답과, 결과 화면의 줄마다 고를 수 있는지(라디오가 켜져 있는지)를 합친다.
 * 돌려주는 목록의 순서는 화면의 줄 순서와 같아야 한다(그 번호로 줄을 누른다): 차량번호가 없는 항목이 있으면 null.
 */
export function toCars(list: readonly Record<string, unknown>[], selectable: readonly boolean[]): ParkingCar[] | null {
  const cars: ParkingCar[] = [];
  for (const [index, car] of list.entries()) {
    const carNumber = car['car_number'];
    if (typeof carNumber !== 'string' || !carNumber.trim()) return null;
    cars.push({
      carNumber,
      exact: car['TF'] === EXACT_FLAG,
      enteredAt: typeof car['enter_datetime'] === 'string' ? car['enter_datetime'] : '',
      selectable: selectable[index] ?? false,
    });
  }
  return cars;
}

/** 적용 화면의 할인권 목록(응답)에서 그 할인권이 몇 번째 줄인지. 없으면 -1 */
export function productIndex(list: readonly Record<string, unknown>[], couponKey: string): number {
  return list.findIndex((item) => String(item['discount_key'] ?? '') === couponKey);
}
