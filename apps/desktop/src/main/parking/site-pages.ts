// 화면 안에서 도는 함수(evaluate에 넘기는 것)가 DOM 타입을 쓴다. 메인 프로세스에는 DOM이 없으므로 그 함수 밖에서는 쓰지 않는다.
/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import type { ParkingAccountPush } from '@deeri/shared';
import { PARKING_LIMITS } from '@deeri/shared';
import type { HTTPResponse, Page } from 'puppeteer-core';
import { IPARKING_HOME_URL, type ParkingCar } from '../../common/parking';
import { sleep, squash, waitHidden, waitShown, waitUntil } from '../mailplug/dom';
import { LOGGED_OUT, siteFailed, siteOk, type SiteResult } from '../mailplug/site-types';
import {
  asEnvelope,
  failureMessage,
  isIparkingLoginUrl,
  isIparkingSignedInUrl,
  isLoginRejected,
  isSameDocument,
  parseCount,
  productIndex,
  resultList,
  SUCCESS_CODE,
  toCars,
  toCoupons,
  type RawCoupon,
} from './mapping';
import { SITE_CHANGED_MESSAGE, SITE_SLOW_MESSAGE, type ApplyOutcome, type ParkingApplyJob, type ParkingCancelJob } from './site-types';

/**
 * 아이파킹 멤버스 화면에서 하는 일들. 화면의 글자와 id는 아이파킹의 것이다.
 * 흐름: 홈(할인권 현황, 차량번호 검색) → 차량 검색 결과(차량 선택) → 할인권 적용(「적용」 → 횟수·메모 → 확인)
 */
const LOGIN_CHECK_MS = 20_000;
const STEP_MS = 15_000;
const POPUP_SETTLE_MS = 1_500;
const POPUP_CLOSE_MS = 5_000;
const MAX_POPUP_ROUNDS = 3;

/** 로그인 화면이 「자동 로그인」으로 다시 로그인할 때 부르는 API */
const LOGIN_API = '/api/oauth/store/authorize';
/** 「자동 로그인」을 체크하고 로그인하면 아이파킹이 localStorage에 남기는 것 */
const SAVED_LOGIN_KEY = 'remember';
/** 로그인 화면에 뜨는 긴급 공지의 닫기(X) 단추 */
const NOTICE_CLOSE = '#noticePopup #popupCancel';
const TICKET_CARD = '#ticketList .list';
const CAR_LIST_API = '/discount/carlist';
const PRODUCT_LIST_API = '/discount/product/list';
const APPLY_API = '/discount/apply';
const APPLY_PAGE = /\/html\/discount-ticket-apply\.html/;
const CAR_ROWS = '#carList tr';
const APPLY_BUTTONS = '#productList button.btn-apply';
const MEMO = '#applyMemo';
const COUNT = '#applyDiscountCount';
const POPUP_OK = '#popupOk';
const POPUP_CANCEL = '#popupCancel';
const CANCEL_API = '/discount/cancel';
const USED_ROWS = '#myDcList tr';
const CANCEL_COUNT = '#cancelDiscountCount';
/** 할인 내역 줄의 단추에 적힌 글: 취소할 수 있을 때만 이 글이다(아니면 "적용중"). */
const CANCEL_LABEL = '취소';

export const CAR_GONE_MESSAGE = '그 차량을 아이파킹에서 찾지 못했습니다. 차량을 다시 찾아 주세요.';
export const CAR_BLOCKED_MESSAGE = '할인을 적용할 수 없는 차량입니다.';
export const COUPON_GONE_MESSAGE = '그 할인권을 아이파킹에서 찾지 못했습니다.';
export const COUPON_EMPTY_MESSAGE = '그 할인권은 지금 적용할 수 없습니다. 잔여 수량을 확인해 주세요.';
export const MEMO_MISSING_MESSAGE = '아이파킹 적용 창에 메모 칸이 없어 적용하지 않았습니다.';
export const COUNT_MISSING_MESSAGE = '아이파킹 적용 창에서 횟수를 정할 수 없어 적용하지 않았습니다.';
export const REVOKE_GONE_MESSAGE =
  '그 차량의 할인 내역에 이 할인권이 없습니다. 아이파킹에서 이미 취소했다면 「취소됨으로 기록」을 눌러 주세요.';
export const REVOKE_BLOCKED_MESSAGE = '아이파킹에서 아직 취소할 수 없는 상태(적용중)입니다. 잠시 후 다시 시도해 주세요.';
export const REVOKE_SHORT_MESSAGE =
  '취소할 수 있는 횟수가 신청한 개수보다 적습니다. 아이파킹에서 일부를 이미 취소했는지 확인한 뒤 마무리해 주세요.';
/** 아이파킹에서 누군가 직접 취소했을 수 있는 경우: 건드리지 않고, 사람이 확인해 기록을 맞추게 한다. */
const ALREADY_CANCELLED_MESSAGES: readonly string[] = [REVOKE_GONE_MESSAGE, REVOKE_SHORT_MESSAGE];
export const CANCEL_UNSURE_MESSAGE =
  '할인권이 취소됐는지 확인하지 못했습니다. 아이파킹에서 직접 확인한 뒤 마무리해 주세요.';
export const APPLY_UNSURE_MESSAGE =
  '할인권이 적용됐는지 확인하지 못했습니다. 아이파킹에서 직접 확인한 뒤, 적용되지 않았을 때만 다시 승인해 주세요.';

/** 홈 화면 위에 뜨는 전체 화면 안내 레이어들 */
const POPUPS = [
  { close: '#gohome', layer: '#information', remember: 'chkRemove2' },
  { close: '#start', layer: '#tutorial', remember: 'chkRemove' },
] as const;

const endsWithPath = (response: HTTPResponse, path: string): boolean => new URL(response.url()).pathname.endsWith(path);

/** 화면이 부르는 API의 응답 하나를 기다려 읽는다. 못 받으면 null */
function capture(page: Page, path: string): Promise<unknown> {
  return page
    .waitForResponse((response) => response.request().method() === 'POST' && endsWithPath(response, path), { timeout: STEP_MS })
    .then((response) => response.json() as Promise<unknown>)
    .catch(() => null);
}

/** 안내 레이어들을 「다시 보지 않기」에 체크하고 닫는다. 하나를 닫으면 뒤의 것이 드러날 수 있어 몇 번 돈다. */
async function dismissPopups(page: Page): Promise<void> {
  // 레이어는 홈 화면이 그려진 직후에 뒤늦게 나타난다.
  await sleep(POPUP_SETTLE_MS);
  for (let round = 0; round < MAX_POPUP_ROUNDS; round += 1) {
    let closed = false;
    for (const popup of POPUPS) {
      if (!(await waitShown(page, popup.close, 0))) continue;
      await page.evaluate((id) => {
        const box = document.getElementById(id);
        if (box instanceof HTMLInputElement && !box.checked) document.querySelector<HTMLElement>(`label[for="${id}"]`)?.click();
      }, popup.remember);
      await page.click(popup.close);
      await waitHidden(page, popup.layer, POPUP_CLOSE_MS);
      closed = true;
    }
    if (!closed) return;
  }
}

/** 「자동 로그인」으로 저장해 둔 로그인이 이 프로필에 없는지. 로그인 화면이 아니거나 읽지 못하면 false */
const savedLoginMissing = async (page: Page): Promise<boolean> =>
  isIparkingLoginUrl(page.url()) && (await page.evaluate((key) => !window.localStorage.getItem(key), SAVED_LOGIN_KEY).catch(() => false));

/** 로그인 화면의 긴급 공지를 닫는다(「다시 보지 않기」가 아니라 닫기만). 닫기 전에는 아이파킹이 자동 로그인을 시작하지 않는다. */
async function closeNotice(page: Page): Promise<void> {
  if (await waitShown(page, NOTICE_CLOSE, 0)) await page.click(NOTICE_CLOSE).catch(() => undefined);
}

/**
 * 홈으로 간다. 아이파킹의 「자동 로그인」은 로그인 화면이 저장해 둔 아이디로 스스로 다시 로그인해 홈으로 넘겨 주는 것이다.
 * 로그인이 풀렸다고 하는 것은 저장해 둔 로그인이 없거나 아이파킹이 그 로그인을 받아 주지 않았을 때뿐이다:
 * 아이파킹이 느리거나 오류를 내 홈으로 넘어가지 못한 것은 잠깐의 실패이고, 다시 인증하게 만들지 않는다.
 */
export async function openHome(page: Page): Promise<SiteResult<null>> {
  let answer: unknown = null;
  const watch = (response: HTTPResponse): void => {
    if (response.request().method() !== 'POST' || !endsWithPath(response, LOGIN_API)) return;
    void response
      .json()
      .then((body: unknown) => (answer = body))
      .catch(() => undefined);
  };
  page.on('response', watch);
  try {
    // 주소의 #만 다르면(앞서 로그인 화면에 머물렀거나 이미 홈이면) 화면이 새로 열리지 않는다.
    const stays = isSameDocument(page.url(), IPARKING_HOME_URL);
    await page.goto(IPARKING_HOME_URL, { waitUntil: 'domcontentloaded' });
    if (stays || isIparkingSignedInUrl(page.url())) await page.reload({ waitUntil: 'domcontentloaded' });
    const seen: { arrival: 'home' | 'logged-out' | 'timeout' } = { arrival: 'timeout' };
    await waitUntil(async () => {
      if (isIparkingSignedInUrl(page.url())) seen.arrival = 'home';
      else if (isLoginRejected(answer) || (await savedLoginMissing(page))) seen.arrival = 'logged-out';
      else await closeNotice(page);
      return seen.arrival !== 'timeout';
    }, LOGIN_CHECK_MS);
    if (seen.arrival === 'logged-out') return LOGGED_OUT;
    if (seen.arrival === 'timeout') return siteFailed(SITE_SLOW_MESSAGE);
  } finally {
    page.off('response', watch);
  }
  if (!(await waitShown(page, TICKET_CARD, LOGIN_CHECK_MS))) return siteFailed(SITE_SLOW_MESSAGE);
  await dismissPopups(page);
  return siteOk(null);
}

/** 화면에는 꾸민 목록이 보이고 원래 select는 숨겨져 있어, DOM에서 고른 값을 읽는다. */
const selectedText = (page: Page, selector: string): Promise<string> =>
  page
    .$eval(selector, (select) => (select as HTMLSelectElement).selectedOptions[0]?.textContent ?? '')
    .then(squash)
    .catch(() => '');

/** 홈 화면의 매장, 주차장, 할인권 잔여 수량을 읽는다. (홈이 떠 있어야 한다) */
export async function readStatus(page: Page): Promise<SiteResult<ParkingAccountPush>> {
  const raw: RawCoupon[] = await page.$$eval(TICKET_CARD, (cards) =>
    cards.map((card) => {
      const title = card.querySelector('.title > span');
      // 제목 안의 「현재기준」 배지(<i>)를 뺀 이름만 남긴다.
      const name = [...(title?.childNodes ?? [])]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .trim();
      const counts = new Map(
        [...card.querySelectorAll('.count > div')].map((cell) => {
          const [label, value] = cell.querySelectorAll('span');
          return [label?.textContent?.trim() ?? '', value?.textContent?.trim() ?? ''] as const;
        }),
      );
      return {
        key: card.querySelector<HTMLElement>('[data-key]')?.dataset['key'] ?? null,
        name,
        remaining: counts.get('잔여') ?? null,
        usedToday: counts.get('금일 사용') ?? null,
      };
    }),
  );
  const coupons = toCoupons(raw);
  if (!coupons) return siteFailed(SITE_CHANGED_MESSAGE);
  const place = async (selector: string): Promise<string> => (await selectedText(page, selector)).slice(0, PARKING_LIMITS.placeNameMax);
  return siteOk({ store: await place('#storeSelect'), parkingLot: await place('#parkingLot'), coupons });
}

interface CarSearch {
  cars: readonly ParkingCar[];
}

/** 홈에서 뒤 4자리로 검색한다: 검색 결과 화면으로 넘어가고, 그 화면이 차량 목록을 부른다. */
export async function searchCars(page: Page, tail: string): Promise<SiteResult<CarSearch>> {
  const listed = capture(page, CAR_LIST_API);
  await page.$eval('#carNumber', (input, value) => {
    (input as HTMLInputElement).value = value;
  }, tail);
  await page.click('button[name="search"]');
  const body = await listed;
  if (body === null) return siteFailed(SITE_SLOW_MESSAGE);
  const list = resultList(body);
  if (!list) return siteFailed(failureMessage(body) ?? SITE_CHANGED_MESSAGE);
  if (list.length > 0 && !(await waitShown(page, CAR_ROWS, STEP_MS))) return siteFailed(SITE_CHANGED_MESSAGE);
  // 고를 수 있는 차인지는 응답이 아니라 결과 화면의 라디오 단추로만 알 수 있다.
  const selectable = await page.$$eval(CAR_ROWS, (rows) => rows.map((row) => row.querySelector<HTMLInputElement>('input[type="radio"]')?.disabled === false));
  const cars = toCars(list, selectable);
  return cars ? siteOk({ cars }) : siteFailed(SITE_CHANGED_MESSAGE);
}

const compact = (text: string): string => text.replace(/\s+/g, '');

const notApplied = (message: string, unsure = false): SiteResult<ApplyOutcome> => siteOk({ applied: false, unsure, message });

/** 검색 결과에서 그 차를 골라 할인권 적용 화면으로 넘어간다. 적용 화면의 할인권 목록(응답)을 돌려준다. */
async function chooseCar(page: Page, cars: readonly ParkingCar[], carNumber: string): Promise<readonly Record<string, unknown>[] | string> {
  const index = cars.findIndex((car) => car.carNumber === carNumber);
  const car = cars[index];
  if (!car) return CAR_GONE_MESSAGE;
  if (!car.selectable) return CAR_BLOCKED_MESSAGE;
  const row = `${CAR_ROWS}[data-index="${index}"]`;
  // 누를 줄에 그 차량번호가 적혀 있는지 본다: 목록이 그사이 바뀌었으면 엉뚱한 차를 고르지 않는다.
  const shown = await page.$eval(row, (element) => element.textContent ?? '').catch(() => '');
  if (!compact(shown).includes(compact(carNumber))) return SITE_CHANGED_MESSAGE;
  await page.click(row);
  const products = capture(page, PRODUCT_LIST_API);
  await page.click('#next');
  const body = await products;
  if (body === null || !(await waitUntil(async () => APPLY_PAGE.test(page.url()), STEP_MS))) return SITE_SLOW_MESSAGE;
  return resultList(body) ?? failureMessage(body) ?? SITE_CHANGED_MESSAGE;
}

/** 적용 화면에서 그 할인권의 「적용」을 눌러 횟수·메모 창을 띄운다. 띄웠으면 null, 아니면 이유 */
async function openConfirm(page: Page, products: readonly Record<string, unknown>[], job: ParkingApplyJob): Promise<string | null> {
  const index = productIndex(products, job.couponKey);
  if (index < 0) return COUPON_GONE_MESSAGE;
  const button = `${APPLY_BUTTONS}[data-index="${index}"]`;
  if (!(await waitShown(page, button, STEP_MS))) return SITE_CHANGED_MESSAGE;
  const row = await page.$eval(button, (element) => ({
    name: element.closest('tr')?.querySelector('td')?.textContent?.trim() ?? '',
    disabled: (element as HTMLButtonElement).disabled,
  }));
  // 줄의 이름이 응답과 다르면 목록이 그사이 바뀐 것이다: 엉뚱한 할인권을 누르지 않는다.
  if (row.name !== String(products[index]?.['disc_name'] ?? '').trim()) return SITE_CHANGED_MESSAGE;
  if (row.disabled) return COUPON_EMPTY_MESSAGE;
  await page.click(button);
  return (await waitShown(page, POPUP_OK, STEP_MS)) ? null : SITE_CHANGED_MESSAGE;
}

/** 창을 닫고 적용하지 않았다고 알린다. */
async function abandon(page: Page, message: string): Promise<SiteResult<ApplyOutcome>> {
  await page.click(POPUP_CANCEL).catch(() => undefined);
  return notApplied(message);
}

/** 입력 칸에 값을 넣고, 화면이 실제로 그 값을 들고 있는지 돌려준다. */
const fill = (page: Page, selector: string, value: string): Promise<boolean> =>
  page.$eval(
    selector,
    (element, text) => {
      const input = element as HTMLInputElement | HTMLTextAreaElement;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return input.value === text;
    },
    value,
  );

/** 횟수·메모 창을 채우고 확인을 누른다. 확인을 누르기 직전에 onConfirm을 부른다. */
async function confirmApply(page: Page, { memo, count }: ParkingApplyJob, onConfirm: () => void): Promise<SiteResult<ApplyOutcome>> {
  const hasMemo = await waitShown(page, MEMO, 0);
  if (!hasMemo && memo) return abandon(page, MEMO_MISSING_MESSAGE);
  if (hasMemo && !(await fill(page, MEMO, memo))) return abandon(page, MEMO_MISSING_MESSAGE);
  // 횟수 칸이 없으면 아이파킹은 1회로 적용한다: 여러 개를 신청했으면 적용하지 않는다.
  const hasCount = await waitShown(page, COUNT, 0);
  if (!hasCount && count !== 1) return abandon(page, COUNT_MISSING_MESSAGE);
  // 칸이 받아 주지 않는 횟수(상한 등)면 다른 개수로 적용하지 않는다.
  if (hasCount && !(await fill(page, COUNT, String(count)))) return abandon(page, COUNT_MISSING_MESSAGE);
  const answered = capture(page, APPLY_API);
  // 여기부터는 무슨 일이 생겨도 적용됐을 수 있다.
  onConfirm();
  await page.click(POPUP_OK);
  const body = await answered;
  // 확인을 누른 뒤에는 답을 못 받아도 적용됐을 수 있다.
  if (body === null) return notApplied(APPLY_UNSURE_MESSAGE, true);
  if (asEnvelope(body).result === SUCCESS_CODE) return siteOk({ applied: true });
  return notApplied(failureMessage(body) ?? APPLY_UNSURE_MESSAGE, failureMessage(body) === null);
}

/**
 * 할인권 하나를 메모와 함께 적용한다. (홈이 떠 있어야 한다)
 * onConfirm은 확인을 누르기 직전에 불린다: 그 전에 난 오류는 적용되지 않은 것이 확실하다.
 */
export async function applyCoupon(page: Page, job: ParkingApplyJob, onConfirm: () => void): Promise<SiteResult<ApplyOutcome>> {
  const found = await searchCars(page, job.tail);
  if (found.kind !== 'ok') return found;
  const products = await chooseCar(page, found.data.cars, job.carNumber);
  if (typeof products === 'string') return notApplied(products);
  const problem = await openConfirm(page, products, job);
  return problem === null ? confirmApply(page, job, onConfirm) : notApplied(problem);
}

type CancelStep = { cancelled: number } | { stopped: SiteResult<ApplyOutcome> };

/** 차량의 할인 내역에서 그 할인권 줄을 찾아 「취소」를 눌러 확인 창을 띄운다. 띄웠으면 null, 아니면 이유 */
async function openCancel(page: Page, couponName: string, wanted: number): Promise<string | null> {
  if (!(await waitShown(page, USED_ROWS, STEP_MS))) return SITE_CHANGED_MESSAGE;
  const rows = await page.$$eval(USED_ROWS, (elements) =>
    elements.map((row) => {
      const cells = row.querySelectorAll('td');
      const button = row.querySelector<HTMLButtonElement>('button[name="cancel"]');
      return {
        name: cells[0]?.textContent?.trim() ?? '',
        count: cells[1]?.textContent?.trim() ?? '',
        index: button?.dataset['index'] ?? null,
        label: button?.textContent?.trim() ?? '',
      };
    }),
  );
  const matches = rows.filter((row) => row.index !== null && row.name === couponName);
  const row = matches[0];
  // 같은 이름의 줄이 여럿이면 어느 것인지 알 수 없다: 누르지 않는다.
  if (!row || matches.length !== 1 || !/^\d+$/.test(row.index ?? '')) return REVOKE_GONE_MESSAGE;
  if (row.label !== CANCEL_LABEL) return REVOKE_BLOCKED_MESSAGE;
  const available = parseCount(row.count.replace(/회$/, ''));
  if (available === null || available < wanted) return REVOKE_SHORT_MESSAGE;
  await page.click(`${USED_ROWS} button[name="cancel"][data-index="${row.index}"]`);
  return (await waitShown(page, POPUP_OK, STEP_MS)) ? null : SITE_CHANGED_MESSAGE;
}

/** 할인 내역에서 한 번 취소한다. 수량 칸이 있으면 남은 만큼 한꺼번에, 없으면 아이파킹이 1회만 취소한다. */
async function cancelOnce(page: Page, job: ParkingCancelJob, left: number, onConfirm: () => void): Promise<CancelStep> {
  const found = await searchCars(page, job.tail);
  if (found.kind !== 'ok') return { stopped: found };
  const products = await chooseCar(page, found.data.cars, job.carNumber);
  if (typeof products === 'string') return { stopped: notApplied(products) };
  const problem = await openCancel(page, job.couponName, left);
  if (problem !== null) return { stopped: notApplied(problem, ALREADY_CANCELLED_MESSAGES.includes(problem)) };
  const hasCount = await waitShown(page, CANCEL_COUNT, 0);
  const amount = hasCount ? left : 1;
  if (hasCount && !(await fill(page, CANCEL_COUNT, String(amount)))) return { stopped: await abandon(page, SITE_CHANGED_MESSAGE) };
  const answered = capture(page, CANCEL_API);
  onConfirm();
  await page.click(POPUP_OK);
  const body = await answered;
  if (body === null) return { stopped: notApplied(CANCEL_UNSURE_MESSAGE, true) };
  if (asEnvelope(body).result === SUCCESS_CODE) return { cancelled: amount };
  return { stopped: notApplied(failureMessage(body) ?? CANCEL_UNSURE_MESSAGE, failureMessage(body) === null) };
}

/**
 * 적용한 할인권을 신청한 개수만큼 취소한다. (홈이 떠 있어야 한다) 결과의 applied는 '취소를 마쳤다'는 뜻이다.
 * 일부만 취소하고 멈췄으면 unsure로 알린다: 사람이 아이파킹에서 확인해 마무리한다.
 */
export async function cancelCoupon(page: Page, job: ParkingCancelJob, onConfirm: () => void): Promise<SiteResult<ApplyOutcome>> {
  let done = 0;
  while (done < job.count) {
    if (done > 0) {
      const home = await openHome(page);
      if (home.kind !== 'ok') return notApplied(partialMessage(done, job.count), true);
    }
    const step = await cancelOnce(page, job, job.count - done, onConfirm);
    if ('stopped' in step) return done === 0 ? step.stopped : notApplied(partialMessage(done, job.count), true);
    done += step.cancelled;
  }
  return siteOk({ applied: true });
}

const partialMessage = (done: number, count: number): string =>
  `${count}회 가운데 ${done}회만 취소했습니다. 아이파킹에서 확인한 뒤 마무리해 주세요.`;
