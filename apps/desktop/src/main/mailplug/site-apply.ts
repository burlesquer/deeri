import type { ElementHandle, Page } from 'puppeteer-core';
import type { LeaveKind, MailplugApplyInput, MailplugPerson } from '../../common/mailplug';
import { brief, clickButton, findButton, retype, sleep, textOf, waitHidden, waitShown, waitUntil } from './dom';
import { settle } from './site-read';
import { LOGGED_OUT, siteFailed, siteOk, type FormChoice, type SiteResult } from './site-types';

/**
 * 휴가 신청. 근태 화면의 "휴가 신청" 창을 열어 사람이 하듯 채우고 신청한다.
 * 단계마다 화면에 실제로 반영됐는지 확인하고, 하나라도 어긋나면 신청 버튼을 누르지 않고 멈춘다.
 */
const MODAL = '.apply-modal';
const NOTICE = '.default-modal:not(.apply-modal)';
const LINE_POPUP = '.member-popup';
const DATE_INPUTS = `${MODAL} .react-datepicker__input-container input`;
const DATE_POPUP = '.react-datepicker-popper';
const SEARCH_INPUT = `${LINE_POPUP} input[placeholder="이름, 직위, 아이디, 소속 입력"]`;
const PEOPLE_ROWS = `${LINE_POPUP} .ppl-list li`;
const MODAL_TIMEOUT_MS = 15_000;
const POPUP_TIMEOUT_MS = 10_000;
const SEARCH_SETTLE_MS = 900;
const RETRY_DELAY_MS = 1_500;
const MAX_OPEN_ATTEMPTS = 5;
const HALF_VALUES: Readonly<Record<Exclude<LeaveKind, 'full'>, { label: string; value: string }>> = {
  am: { label: '오전', value: 'am' },
  pm: { label: '오후', value: 'pm' },
};
const ROLE_TITLES = { approver: '결재', reference: '참조' } as const;
type Role = keyof typeof ROLE_TITLES;

/** 단계가 어긋났다: 사용자에게 보여 줄 말을 담는다. */
class StepError extends Error {}
const stop = (message: string): never => {
  throw new StepError(message);
};

export const APPLY_FAILED_MESSAGE = '휴가를 신청하지 못했습니다. 잠시 후 다시 시도해 주세요.';
export const APPLY_UNSURE_MESSAGE = '신청이 접수됐는지 확인하지 못했습니다. 내 신청 목록을 확인해 주세요.';

/** 근태 자료가 다 오기 전에 누르면 신청 창 대신 안내 창이 뜬다: 닫고 다시 누른다. */
export async function openModal(page: Page): Promise<void> {
  await settle(page);
  let lastNotice = '';
  for (let attempt = 1; attempt <= MAX_OPEN_ATTEMPTS; attempt += 1) {
    if (!(await clickButton(page, 'body', '휴가 신청', false))) stop('메일플러그에서 휴가 신청 버튼을 찾지 못했습니다.');
    let opened: 'modal' | 'notice' | null = null;
    await waitUntil(async () => {
      if (await waitShown(page, MODAL, 0)) opened = 'modal';
      else if (await waitShown(page, NOTICE, 0)) opened = 'notice';
      return opened !== null;
    }, MODAL_TIMEOUT_MS);
    if (opened === 'modal') return;
    lastNotice = await textOf(page, NOTICE);
    await clickButton(page, NOTICE, '확인');
    await waitHidden(page, NOTICE, MODAL_TIMEOUT_MS);
    await sleep(RETRY_DELAY_MS);
  }
  stop(lastNotice ? `메일플러그가 신청 창을 열어 주지 않습니다: ${brief(lastNotice)}` : '메일플러그의 휴가 신청 창이 열리지 않습니다.');
}

const KIND_CONTROL = `${MODAL} .mds-select__value-container`;
// 종류 목록은 신청 창 바깥에 그려진다.
const KIND_OPTIONS = '[id$="-listbox"] [class*="-option"]';
const KIND_ATTEMPTS = 3;
const KIND_CHANGED_MESSAGE = '메일플러그의 휴가 종류 목록이 바뀌었습니다. 신청 화면을 다시 열어 주세요.';
const selectedKind = async (page: Page): Promise<string> => (await textOf(page, KIND_CONTROL)).trim();

/** "종류"에서 휴가 종류를 고른다. 목록의 개수와 그 자리의 이름이 우리가 아는 것과 같을 때만 고른다. */
async function pickKind(page: Page, form: FormChoice): Promise<void> {
  const control = (await page.$(KIND_CONTROL)) ?? stop('메일플러그 신청 창에서 종류 칸을 찾지 못했습니다.');
  await control.click();
  await waitUntil(async () => (await page.$$(KIND_OPTIONS)).length > 0, POPUP_TIMEOUT_MS);
  const options = await page.$$(KIND_OPTIONS);
  const names = await Promise.all(options.map((option) => option.evaluate((element) => (element as HTMLElement).innerText.trim())));
  const target = options[form.index];
  if (!target || names.length !== form.count || names[form.index] !== form.name) {
    await page.keyboard.press('Escape');
    return stop(KIND_CHANGED_MESSAGE);
  }
  await target.click();
}

/**
 * 신청 창은 뜬 직후 한 번 더 그려질 때가 있어, 잡아 둔 칸이 그사이 사라지면 누르지 못한다(실제로 겪었다).
 * 그때는 칸을 새로 찾아 몇 번 다시 해 본다. 목록이 우리가 아는 것과 다르면 다시 하지 않는다.
 */
async function selectKind(page: Page, form: FormChoice): Promise<void> {
  for (let attempt = 1; attempt <= KIND_ATTEMPTS; attempt += 1) {
    if ((await selectedKind(page)) === form.name) return;
    try {
      await pickKind(page, form);
    } catch (error) {
      if (error instanceof StepError || attempt === KIND_ATTEMPTS) throw error;
      await page.keyboard.press('Escape');
      await sleep(RETRY_DELAY_MS);
      continue;
    }
    if (await waitUntil(async () => (await selectedKind(page)) === form.name, POPUP_TIMEOUT_MS)) return;
  }
  stop(`휴가 종류가 ${form.name}(으)로 바뀌지 않았습니다.`);
}

const dateInput = async (page: Page, index: number): Promise<ElementHandle<Element>> =>
  (await page.$$(DATE_INPUTS))[index] ?? stop('메일플러그 신청 창에서 날짜 칸을 찾지 못했습니다.');
const inputValue = (input: ElementHandle<Element>): Promise<string> => input.evaluate((element) => (element as HTMLInputElement).value);

/** 달력 팝업(신청 창 바깥에 그려진다)에서 연·월을 고르고 날짜 칸을 누른다. */
async function pickDate(page: Page, index: number, day: string): Promise<void> {
  const input = await dateInput(page, index);
  if ((await inputValue(input)) === day) return;
  await input.click();
  if (!(await waitShown(page, DATE_POPUP, POPUP_TIMEOUT_MS))) stop('메일플러그의 달력이 열리지 않습니다.');
  const popup = (await page.$$(DATE_POPUP)).at(-1) ?? stop('메일플러그의 달력이 열리지 않습니다.');
  const [yearSelect, monthSelect] = await popup.$$('select');
  if (!yearSelect || !monthSelect) stop('메일플러그의 달력 모양이 바뀌었습니다.');
  const [year, month, date] = [day.slice(0, 4), Number(day.slice(5, 7)), Number(day.slice(8, 10))];
  // 월 옵션은 값이 0~11이다.
  const picked = [...(await yearSelect!.select(year)), ...(await monthSelect!.select(String(month - 1)))];
  if (picked.length !== 2) stop(`${day}: 메일플러그 달력에서 고를 수 없는 날짜입니다.`);

  const cell = await popup.$(`.react-datepicker__day--${String(date).padStart(3, '0')}:not(.react-datepicker__day--outside-month)`);
  if (!cell) stop(`${day}: 메일플러그 달력에서 고를 수 없는 날짜입니다.`);
  if ((await cell!.evaluate((element) => element.getAttribute('aria-disabled'))) === 'true') {
    await page.keyboard.press('Escape');
    stop(`${day}: 메일플러그에서 휴가를 낼 수 없는 날짜입니다.`);
  }
  await cell!.click();
  const actual = await inputValue(await dateInput(page, index));
  if (actual !== day) stop(`날짜가 ${day}(으)로 들어가지 않았습니다. (${actual || '빈칸'})`);
  if (await waitShown(page, DATE_POPUP, 0)) await page.keyboard.press('Escape');
}

async function fillDates(page: Page, input: MailplugApplyInput): Promise<void> {
  if (input.kind === 'full') {
    if (!(await clickButton(page, MODAL, '종일'))) stop('메일플러그 신청 창의 모양이 바뀌었습니다.');
    await pickDate(page, 0, input.from);
    await pickDate(page, 1, input.to);
    // 마지막일을 바꾸면서 시작일이 따라 움직였는지 다시 본다.
    const start = await inputValue(await dateInput(page, 0));
    if (start !== input.from) stop(`시작일이 ${input.from}이 아니라 ${start}(으)로 바뀌었습니다.`);
    return;
  }
  const half = HALF_VALUES[input.kind];
  if (!(await clickButton(page, MODAL, '반차'))) stop('메일플러그 신청 창의 모양이 바뀌었습니다.');
  await pickDate(page, 0, input.from);
  const label = await page.evaluateHandle(
    (query, text) => [...document.querySelectorAll(`${query} label`)].find((element) => element.textContent?.includes(text)) ?? null,
    MODAL,
    half.label,
  );
  await (label.asElement() as ElementHandle<Element> | null)?.click();
  const checked = await page
    .$eval(`${MODAL} input[type="radio"][value="${half.value}"]`, (element) => (element as HTMLInputElement).checked)
    .catch(() => false);
  if (!checked) stop(`${half.label} 반차가 골라지지 않았습니다.`);
}

async function fillReason(page: Page, reason: string): Promise<void> {
  if (!reason) return;
  if (!(await page.$(`${MODAL} textarea`))) await clickButton(page, MODAL, '사유');
  const area = (await page.$(`${MODAL} textarea`)) ?? stop('메일플러그 신청 창에서 사유 칸을 찾지 못했습니다.');
  await retype(page, area, reason);
  const typed = await area.evaluate((element) => (element as HTMLTextAreaElement).value);
  if (typed !== reason) stop('사유가 제대로 들어가지 않았습니다.');
}

/** 오른쪽 선택 목록: 첫 번째 목록이 결재, 두 번째가 참조 */
const selectedCount = (page: Page, role: Role): Promise<number> =>
  page.$eval(
    LINE_POPUP,
    (popup, index) => popup.querySelectorAll('.selected-list ul.sb-user-list')[index]?.querySelectorAll('li').length ?? 0,
    role === 'approver' ? 0 : 1,
  );

/** 아이디로 찾아, 목록에서 바로 그 사람(이름 뒤에 (아이디)가 적힌 줄)만 골라 결재/참조 칸으로 옮긴다. */
async function addPerson(page: Page, person: MailplugPerson, role: Role): Promise<void> {
  const who = `${ROLE_TITLES[role]} ${person.name}`;
  const search = (await page.$(SEARCH_INPUT)) ?? stop('메일플러그 결재선 창의 모양이 바뀌었습니다.');
  await retype(page, search, person.userid);
  await page.keyboard.press('Enter');
  await sleep(SEARCH_SETTLE_MS);

  const rows = await page.$$(PEOPLE_ROWS);
  const titles = await Promise.all(rows.map((row) => row.evaluate((element) => (element as HTMLElement).title)));
  const matches = rows.filter((_, index) => titles[index]?.includes(`(${person.userid})`));
  if (matches.length !== 1) stop(`${who}: 메일플러그에서 이 사람을 찾지 못했습니다. 결재선을 다시 골라 주세요.`);

  const before = await selectedCount(page, role);
  const label = (await matches[0]!.$('label')) ?? stop('메일플러그 결재선 창의 모양이 바뀌었습니다.');
  await label.click();
  const move = (await page.$(`${LINE_POPUP} button[title="${ROLE_TITLES[role]}"]`)) ?? stop('메일플러그 결재선 창의 모양이 바뀌었습니다.');
  await move.click();
  const moved = await waitUntil(async () => (await selectedCount(page, role)) === before + 1, POPUP_TIMEOUT_MS);
  if (!moved) stop(`${who}: 결재선에 넣을 수 없는 사람입니다. 결재선을 다시 골라 주세요.`);
}

/** 신청 창 아래에 실제로 적힌 결재선(본인 제외)과 참조에 적힌 글 */
const appliedLine = async (page: Page): Promise<{ approvers: string[]; references: string[] }> => {
  // 화면 안에서 도는 함수 안에는 이름 붙은 함수를 두지 않는다: 묶는 도구가 끼워 넣는 도우미가 화면에는 없다.
  const texts = (query: string): Promise<string[]> =>
    page.$$eval(`${MODAL} ${query}`, (elements) => elements.map((element) => (element as HTMLElement).innerText));
  return { approvers: await texts('.mp-status .user-box.line .mp-name'), references: await texts('.data-cf .chip') };
};

/** 고른 사람들이 그 순서 그대로 적혔는지 */
const sameLine = (shown: readonly string[], wanted: readonly MailplugPerson[]): boolean =>
  shown.length === wanted.length && wanted.every((person, index) => shown[index]?.includes(person.name));

async function fillLine(page: Page, input: MailplugApplyInput): Promise<void> {
  const open = await page.evaluateHandle(
    (query) => [...document.querySelectorAll(`${query} p`)].find((element) => element.textContent?.trim() === '결재선')?.nextElementSibling ?? null,
    MODAL,
  );
  const button = open.asElement() ?? stop('메일플러그 신청 창에서 결재선 버튼을 찾지 못했습니다.');
  await (button as ElementHandle<Element>).click();
  if (!(await waitShown(page, LINE_POPUP, POPUP_TIMEOUT_MS))) stop('메일플러그의 결재선 창이 열리지 않습니다.');
  await sleep(SEARCH_SETTLE_MS);
  // 비어 있지 않으면 우리가 고른 것과 섞인다.
  if ((await selectedCount(page, 'approver')) + (await selectedCount(page, 'reference')) > 0) {
    stop('메일플러그에 미리 정해진 결재선이 있어 자동으로 신청할 수 없습니다. 메일플러그에서 직접 신청해 주세요.');
  }
  for (const person of input.approvers) await addPerson(page, person, 'approver');
  for (const person of input.references) await addPerson(page, person, 'reference');

  // 이 "저장"은 서버에 쓰지 않고 지금 신청서에만 반영된다.
  if (!(await clickButton(page, LINE_POPUP, '저장'))) stop('메일플러그 결재선 창의 모양이 바뀌었습니다.');
  if (!(await waitHidden(page, LINE_POPUP, POPUP_TIMEOUT_MS))) stop('메일플러그의 결재선 창이 닫히지 않습니다.');
  const applied = await appliedLine(page);
  if (!sameLine(applied.approvers, input.approvers) || !sameLine(applied.references, input.references)) {
    stop('결재선이 신청서에 다르게 들어갔습니다. 메일플러그에서 직접 확인해 주세요.');
  }
}

/** "신청 후 닫기"를 누르고, 창이 닫히거나 "신청되었습니다" 안내가 뜨는지 본다. */
async function submit(page: Page): Promise<SiteResult<null>> {
  const button = (await findButton(page, MODAL, '신청 후 닫기')) ?? stop('메일플러그 신청 창에서 신청 버튼을 찾지 못했습니다.');
  await button.click();
  let outcome: 'closed' | 'notice' | null = null;
  await waitUntil(async () => {
    if (await waitShown(page, NOTICE, 0)) outcome = 'notice';
    else if (!(await waitShown(page, MODAL, 0))) outcome = 'closed';
    return outcome !== null;
  }, MODAL_TIMEOUT_MS);
  // 로그인이 풀려 로그인 화면으로 넘어가도 신청 창은 사라진다: 접수된 것이 아니다.
  if (/\/auth\/login/.test(page.url())) return LOGGED_OUT;
  if (outcome === 'closed') return siteOk(null);
  if (outcome === null) return siteFailed(APPLY_UNSURE_MESSAGE);
  const message = await textOf(page, NOTICE);
  await clickButton(page, NOTICE, '확인');
  return message.includes('신청되었습니다') ? siteOk(null) : siteFailed(message ? `메일플러그: ${brief(message)}` : APPLY_FAILED_MESSAGE);
}

/** 결재선 창을 거치며 신청서가 다시 그려졌을 수 있다: 누르기 직전에 날짜와 사유를 한 번 더 본다. */
async function recheck(page: Page, input: MailplugApplyInput, form: FormChoice | null): Promise<void> {
  if (form && (await selectedKind(page)) !== form.name) stop('신청서의 휴가 종류가 고른 것과 다릅니다. 다시 시도해 주세요.');
  const dates = await page.$$eval(DATE_INPUTS, (inputs) => inputs.map((element) => (element as HTMLInputElement).value));
  const wanted = input.kind === 'full' ? [input.from, input.to] : [input.from];
  if (wanted.some((day, index) => dates[index] !== day)) stop('신청서의 날짜가 고른 것과 다릅니다. 다시 시도해 주세요.');
  if (input.kind !== 'full') {
    const checked = await page
      .$eval(`${MODAL} input[type="radio"][value="${HALF_VALUES[input.kind].value}"]`, (element) => (element as HTMLInputElement).checked)
      .catch(() => false);
    if (!checked) stop('신청서의 반차 구분이 고른 것과 다릅니다. 다시 시도해 주세요.');
  }
  if (input.reason) {
    const typed = await page.$eval(`${MODAL} textarea`, (element) => (element as HTMLTextAreaElement).value).catch(() => '');
    if (typed !== input.reason) stop('신청서의 사유가 적은 것과 다릅니다. 다시 시도해 주세요.');
  }
}

/** 신청서를 채운다. 신청 버튼은 누르지 않는다. */
export async function fillLeave(page: Page, input: MailplugApplyInput, form: FormChoice | null = null): Promise<void> {
  await openModal(page);
  // 종류를 바꾸면 신청서가 새로 그려지므로 가장 먼저 고른다. form이 없으면 처음 골라져 있는 종류 그대로 둔다.
  if (form) await selectKind(page, form);
  await fillDates(page, input);
  await fillReason(page, input.reason);
  await fillLine(page, input);
  await recheck(page, input, form);
}

/** 근태 화면이 떠 있는 탭에서 휴가를 신청한다. */
export async function applyLeave(page: Page, input: MailplugApplyInput, form: FormChoice): Promise<SiteResult<null>> {
  try {
    await fillLeave(page, input, form);
    return await submit(page);
  } catch (error) {
    if (error instanceof StepError) return siteFailed(error.message);
    throw error;
  }
}
