import type { Page } from 'puppeteer-core';
import { MAILPLUG_ATTENDANCE_URL, MAILPLUG_MY_DOCUMENTS_URL, type MailplugDoc, type MailplugLeave } from '../../common/mailplug';
import { textOf, waitUntil } from './dom';
import { documentTotal, isDocumentList, toAnnuals, toDocs, toForms, toLeaves, toMe, toPeople, type MailplugMe } from './mapping';
import { LOGGED_OUT, siteFailed, siteOk, type CoreData, type SiteResult } from './site-types';

/**
 * 조회(읽기 전용). 근태 화면이 스스로 부르는 API의 응답을 받아 읽는다.
 * 요청에는 화면만 만들 수 있는 증명이 붙으므로, 우리가 직접 부르지 않고 화면이 부르게 한다.
 */
const READY_TIMEOUT_MS = 30_000;
const RESPONSE_TIMEOUT_MS = 30_000;
const SETTLE_TIMEOUT_MS = 10_000;
const LOGIN_PATH = /\/auth\/login/;
const API_DOMAIN = 'mailplug.com';
const DOCUMENTS_PATH = '/api/v2/worknote/documents';
const DOCS_PAGE_SIZE = 100;
const MAX_DOC_PAGES = 10;
const MAX_MONTH_STEPS = 30;
const DOC_STATES = ['wait', 'approve', 'reject'] as const;
const MONTH_TITLE = '#titleMonth';
const DOCS_TABLE_HEAD = 'table.datatable1 thead';

export const CHANGED_MESSAGE = '메일플러그 화면이 바뀌어 자료를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.';
export const SLOW_MESSAGE = '메일플러그가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.';

type Arrival = 'app' | 'login' | 'timeout';

/**
 * 화면이 부르는 API의 성공 응답 하나를 기다려 읽는다. 못 받으면 null.
 * 토큰이 만료돼 있으면 첫 호출은 401이고 화면이 토큰을 갱신한 뒤 다시 부르므로, 성공한 응답만 잡는다.
 */
function capture(page: Page, wanted: (url: URL) => boolean): Promise<unknown> {
  return page
    .waitForResponse((response) => response.ok() && response.request().method() === 'GET' && fromApi(response.url(), wanted), {
      timeout: RESPONSE_TIMEOUT_MS,
    })
    .then((response) => response.json() as Promise<unknown>)
    .catch(() => null);
}

/** 메일플러그의 API가 보낸 응답만 받는다. 화면에 끼어든 다른 곳의 응답은 보지 않는다. */
function fromApi(address: string, wanted: (url: URL) => boolean): boolean {
  const url = new URL(address);
  return url.protocol === 'https:' && (url.hostname === API_DOMAIN || url.hostname.endsWith(`.${API_DOMAIN}`)) && wanted(url);
}

/** 주소로 가서, 화면이 떴는지(로그인됨) 로그인 화면으로 튕겼는지 가린다. 화면이 한 장짜리라 응답 코드로는 알 수 없다. */
export async function arrive(page: Page, url: string, ready: () => Promise<boolean>): Promise<Arrival> {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  let outcome: Arrival = 'timeout';
  await waitUntil(async () => {
    if (LOGIN_PATH.test(page.url())) outcome = 'login';
    else if (await ready()) outcome = 'app';
    return outcome !== 'timeout';
  }, READY_TIMEOUT_MS);
  return outcome;
}

export const attendanceReady = (page: Page): Promise<boolean> =>
  page.evaluate(() => [...document.querySelectorAll('button')].some((button) => button.innerText.trim().startsWith('휴가 신청')));

const docsReady = (page: Page): Promise<boolean> => page.evaluate((query) => document.querySelector(query) !== null, DOCS_TABLE_HEAD);

const isTeamDocuments = (url: URL, month: string): boolean =>
  url.pathname === DOCUMENTS_PATH &&
  url.searchParams.has('departmentIds') &&
  (url.searchParams.get('approveDateStart') ?? '').startsWith(month);

const monthIndex = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const monthFromIndex = (index: number): string => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
const MONTH_PATTERN = /^\d{4}-\d{2}$/;

/** 근태 화면을 열어 내 정보, 남은 연차, 구성원, 이번 달 팀 휴가를 한 번에 받는다. */
export async function readCore(page: Page): Promise<SiteResult<CoreData>> {
  const pending = Promise.all([
    capture(page, (url) => url.pathname.endsWith('/worknote/annuals/me/vacation-form')),
    capture(page, (url) => isTeamDocuments(url, '')),
    capture(page, (url) => url.pathname.endsWith('/worknote/employees/simple/')),
    capture(page, (url) => url.pathname === '/api/v1/worknote/employees/'),
  ]);
  const arrival = await arrive(page, MAILPLUG_ATTENDANCE_URL, () => attendanceReady(page));
  if (arrival === 'login') return LOGGED_OUT;
  if (arrival === 'timeout') return siteFailed(SLOW_MESSAGE);

  const [annualJson, teamJson, peopleJson, meJson] = await pending;
  const [annuals, forms, people, me] = [toAnnuals(annualJson), toForms(annualJson), toPeople(peopleJson), toMe(meJson)];
  const month = await textOf(page, MONTH_TITLE);
  if (!annuals || !forms || !people || !me || !isDocumentList(teamJson) || !MONTH_PATTERN.test(month)) return siteFailed(CHANGED_MESSAGE);
  return siteOk({ me, annuals, forms, people, month, leaves: toLeaves(teamJson, me.employeeId) });
}

/** 근태 화면의 달력을 이전/다음 버튼으로 그 달까지 넘기고, 그 달의 팀 휴가를 받는다. 근태 화면이 떠 있어야 한다. */
export async function readMonth(page: Page, target: string, me: MailplugMe): Promise<SiteResult<readonly MailplugLeave[]>> {
  const shown = await textOf(page, MONTH_TITLE);
  if (!MONTH_PATTERN.test(shown)) return siteFailed(CHANGED_MESSAGE);
  let current = monthIndex(shown);
  const goal = monthIndex(target);
  const step = Math.sign(goal - current);
  if (step === 0 || Math.abs(goal - current) > MAX_MONTH_STEPS) return siteFailed(CHANGED_MESSAGE);

  let json: unknown = null;
  while (current !== goal) {
    current += step;
    const next = capture(page, (url) => isTeamDocuments(url, monthFromIndex(current)));
    await page.click(step > 0 ? '#goNextMonth' : '#goPrevMonth');
    json = await next;
    if (!isDocumentList(json)) return siteFailed(LOGIN_PATH.test(page.url()) ? SLOW_MESSAGE : CHANGED_MESSAGE);
  }
  return siteOk(toLeaves(json, me.employeeId));
}

/** "내 신청 문서" 화면을 상태·쪽별 주소로 열고, 화면이 부르는 목록 응답을 모은다. */
export async function readDocs(page: Page): Promise<SiteResult<readonly MailplugDoc[]>> {
  const docs: MailplugDoc[] = [];
  for (const status of DOC_STATES) {
    let seen = 0;
    for (let number = 1; number <= MAX_DOC_PAGES; number += 1) {
      const response = capture(
        page,
        (url) =>
          url.pathname === DOCUMENTS_PATH &&
          url.searchParams.has('employeeId') &&
          url.searchParams.get('status') === status &&
          url.searchParams.get('page') === String(number),
      );
      const query = `?all=&limit=${DOCS_PAGE_SIZE}&page=${number}&status=${status}`;
      const arrival = await arrive(page, MAILPLUG_MY_DOCUMENTS_URL + query, () => docsReady(page));
      if (arrival === 'login') return LOGGED_OUT;
      if (arrival === 'timeout') return siteFailed(SLOW_MESSAGE);
      const json = await response;
      if (!isDocumentList(json)) return siteFailed(CHANGED_MESSAGE);
      const batch = (json as { value: unknown[] }).value.length;
      docs.push(...toDocs(json));
      seen += batch;
      const total = documentTotal(json);
      // 전체 수를 모르면 덜 찬 쪽이 나올 때까지 넘긴다.
      if (batch === 0 || (total === null ? batch < DOCS_PAGE_SIZE : seen >= total)) break;
    }
  }
  // 가까운 날이 위로 오게 한다.
  return siteOk([...docs].sort((a, b) => b.from.localeCompare(a.from) || b.id - a.id));
}

/** 화면의 첫 호출들이 끝나기를 기다린다. 끝나지 않아도 넘어간다. */
export const settle = (page: Page): Promise<void> => page.waitForNetworkIdle({ timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined);
