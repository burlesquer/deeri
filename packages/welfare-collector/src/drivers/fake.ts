import type {
  CollectedItem,
  CollectorCaptureRequest,
  CollectorCaptureResult,
  CollectorCollectMonthsRequest,
  CollectorCollectRequest,
  CollectorCollectResult,
  CollectorCredentials,
  CollectorFailure,
  CollectorVerifyResult,
} from '@deeri/shared';
import type { Driver, MonthSink } from './driver.js';
import { encodeSolidPng } from './png.js';

/** 이 값들을 넣으면 정해진 실패가 난다. 개발·테스트에서 실패 화면을 확인할 때 쓴다. */
export const FAKE_NO_BROWSER_PASSWORD = 'no-browser';
export const FAKE_WRONG_PASSWORD = 'wrong';
export const FAKE_SITE_ERROR_PASSWORD = 'site-error';
export const FAKE_MISSING_CARD_SUFFIX = '0000';

const ITEMS_PER_MONTH = 6;
const AMOUNT_UNIT = 100;
const MIN_AMOUNT_UNITS = 35;
const AMOUNT_RANGE_UNITS = 400;
/** 끝자리 하나는 순번으로 쓴다. 8자리(10000000~99999999)를 넘지 않는 범위 */
const APPROVAL_NO_SLOTS = 9_000_000;
const APPROVAL_NO_BASE = 10_000_000;
const CAPTURE_SIZE = 16;

const MERCHANTS: readonly { name: string; category: string }[] = [
  { name: '김밥천국 역삼점', category: '일반한식' },
  { name: '스타벅스 강남R점', category: '커피전문점' },
  { name: 'GS25 테헤란로점', category: '편의점' },
  { name: '본죽&비빔밥', category: '일반한식' },
  { name: '맥도날드 선릉점', category: '패스트푸드' },
  { name: '교보문고 강남점', category: '서적' },
  { name: '이디야커피', category: '커피전문점' },
  { name: '홍콩반점0410', category: '중식' },
];

function hashString(text: string): number {
  let hash = 2166136261;
  for (const char of text) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** 씨앗이 같으면 항상 같은 수열을 내는 난수기(mulberry32) */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function daysInMonth(month: string): number {
  const [year, monthNo] = month.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, monthNo ?? 1, 0)).getUTCDate();
}

/** month 한 달치 내역. 달이 같으면 언제 불러도 같다. 날짜 오름차순. */
function itemsForMonth(month: string): readonly Omit<CollectedItem, 'category'>[] {
  const random = createRandom(hashString(month));
  const lastDay = daysInMonth(month);
  const drafts = Array.from({ length: ITEMS_PER_MONTH }, (_unused, i) => {
    const day = 1 + Math.floor(random() * lastDay);
    const merchantIndex = Math.floor(random() * MERCHANTS.length);
    const amount = (MIN_AMOUNT_UNITS + Math.floor(random() * AMOUNT_RANGE_UNITS)) * AMOUNT_UNIT;
    // 뒤에 순번을 붙여 한 달 안에서 승인번호가 겹치지 않게 한다.
    const approvalNo = String(APPROVAL_NO_BASE + Math.floor(random() * APPROVAL_NO_SLOTS) * 10 + i);
    return {
      approvalNo,
      date: `${month}-${String(day).padStart(2, '0')}`,
      merchant: MERCHANTS[merchantIndex]?.name ?? '',
      amount,
    };
  });
  return drafts.toSorted((a, b) => a.date.localeCompare(b.date) || a.approvalNo.localeCompare(b.approvalNo));
}

function categoryOf(merchant: string): string | null {
  return MERCHANTS.find((entry) => entry.name === merchant)?.category ?? null;
}

function failureFor(credentials: CollectorCredentials): CollectorFailure | null {
  if (credentials.password === FAKE_WRONG_PASSWORD) {
    return { ok: false, reason: 'LOGIN_FAILED', detail: 'fake: login rejected' };
  }
  if (credentials.password === FAKE_NO_BROWSER_PASSWORD) {
    return { ok: false, reason: 'BROWSER_NOT_FOUND', detail: 'fake: no browser on this PC' };
  }
  if (credentials.password === FAKE_SITE_ERROR_PASSWORD) {
    return { ok: false, reason: 'SITE_ERROR', detail: 'fake: site unavailable' };
  }
  if (credentials.cardSuffix === FAKE_MISSING_CARD_SUFFIX) {
    return { ok: false, reason: 'CARD_NOT_FOUND', detail: 'fake: no card with that suffix' };
  }
  return null;
}

/** 네트워크도 브라우저도 쓰지 않는, 결과가 정해져 있는 드라이버 */
export function createFakeDriver(): Driver {
  async function verify(credentials: CollectorCredentials): Promise<CollectorVerifyResult> {
    return failureFor(credentials) ?? { ok: true };
  }

  async function collect(request: CollectorCollectRequest): Promise<CollectorCollectResult> {
    const failure = failureFor(request.credentials);
    if (failure) return failure;
    const known = new Set(request.knownApprovalNos);
    const items = itemsForMonth(request.month)
      .filter((item) => item.date <= request.today)
      .map((item) => ({
        ...item,
        category: known.has(item.approvalNo) ? null : categoryOf(item.merchant),
      }));
    return { ok: true, items };
  }

  async function collectMonths(
    { credentials, months, today }: CollectorCollectMonthsRequest,
    sink: MonthSink,
  ): Promise<{ ok: true } | CollectorFailure> {
    for (const { month, knownApprovalNos } of months) {
      const collected = await collect({ credentials, month, today, knownApprovalNos });
      if (!collected.ok) return collected;
      sink.started(month);
      if (!(await sink.done(month, collected.items))) break;
    }
    return { ok: true };
  }

  async function capture(request: CollectorCaptureRequest): Promise<CollectorCaptureResult> {
    const failure = failureFor(request.credentials);
    if (failure) return failure;
    // 달마다 색이 달라서 눈으로도 어느 달 캡처인지 구분된다.
    const seed = hashString(request.month);
    const color: [number, number, number] = [seed & 0xff, (seed >>> 8) & 0xff, (seed >>> 16) & 0xff];
    return { ok: true, png: new Uint8Array(encodeSolidPng(CAPTURE_SIZE, CAPTURE_SIZE, color)) };
  }

  return { verify, collect, collectMonths, capture };
}
