import type { ElementHandle, Page } from 'puppeteer-core';
import { MAILPLUG_MY_DOCUMENTS_URL, type MailplugDoc } from '../../common/mailplug';
import { brief, clickButton, squash, textOf, waitShown, waitUntil } from './dom';
import { arrive, settle, SLOW_MESSAGE } from './site-read';
import { LOGGED_OUT, siteFailed, siteOk, type SiteResult } from './site-types';

/**
 * 신청 철회. "내 신청 문서"의 결재 대기 목록에서 그 문서의 줄을 찾아 철회 버튼을 누른다.
 * 결재 대기 문서에는 문서번호가 없어(승인돼야 붙는다) 목록에 번호 칸도 없다: 신청 기간과 종류로 줄을 가린다.
 * 철회한 문서는 바로 지워져 되돌릴 수 없으므로, 날짜·구분·종류가 모두 맞는 줄이 정확히 하나일 때만 누른다.
 */
const TABLE = 'table.datatable1';
const CONFIRM = '.default-modal.dialog-modal';
const DIALOG_TIMEOUT_MS = 10_000;
const WAIT_QUERY = '?all=&limit=100&page=1&status=wait';
const PERIOD_HEAD = '신청 기간';
const FORM_HEAD = '종류';
/** 신청 기간 칸의 날짜: "26-12-24 (목) 1d (8h)", "26-11-26 (목) 오후 (4h)" */
const DAY_IN_PERIOD = /\d{2}-\d{2}-\d{2}/g;
const HALF_WORDS = { am: '오전', pm: '오후' } as const;

export const WITHDRAW_NOT_FOUND_MESSAGE = '철회할 문서를 메일플러그에서 찾지 못했습니다. 이미 결재됐거나 철회됐을 수 있습니다.';
export const WITHDRAW_UNSURE_MESSAGE = '날짜와 종류가 같은 결재 대기 문서가 둘 이상이라 어느 것인지 가릴 수 없습니다. 메일플러그에서 직접 철회해 주세요.';
export const WITHDRAW_FAILED_MESSAGE = '철회를 눌렀지만 문서가 남아 있습니다. 메일플러그에서 직접 확인해 주세요.';
export const WITHDRAW_CHANGED_MESSAGE = '메일플러그의 문서 목록 모양이 바뀌어 철회할 수 없습니다. 메일플러그에서 직접 철회해 주세요.';

/** 목록의 한 줄에서 읽은 것 */
export interface WithdrawRow {
  period: string;
  form: string;
}

/** 그 줄이 이 문서의 것인지: 시작일, 마지막일, 구분(종일/오전/오후), 종류가 모두 같아야 한다. (순수 계산) */
export function isRowOf(row: WithdrawRow, doc: Pick<MailplugDoc, 'from' | 'to' | 'kind' | 'form'>): boolean {
  const days = row.period.match(DAY_IN_PERIOD) ?? [];
  const short = (day: string): string => day.slice(2);
  if (days[0] !== short(doc.from) || (days.at(-1) ?? '') !== short(doc.to)) return false;
  const half = (['am', 'pm'] as const).find((kind) => row.period.includes(HALF_WORDS[kind])) ?? 'full';
  return half === doc.kind && row.form === doc.form;
}

interface Row extends WithdrawRow {
  handle: ElementHandle<Element>;
}

/** 철회 버튼이 있는 줄들. 표의 제목에서 신청 기간과 종류 칸을 찾지 못하면 null */
async function withdrawableRows(page: Page): Promise<Row[] | null> {
  const heads = await page.$$eval(`${TABLE} thead th`, (cells) => cells.map((cell) => (cell as HTMLElement).innerText.trim()));
  const [periodAt, formAt] = [heads.indexOf(PERIOD_HEAD), heads.indexOf(FORM_HEAD)];
  if (periodAt < 0 || formAt < 0) return null;
  const handles = await page.$$(`${TABLE} tbody tr`);
  const rows = await Promise.all(
    handles.map(async (handle) => {
      const read = await handle.evaluate((row) => ({
        cells: [...(row as HTMLTableRowElement).cells].map((cell) => cell.innerText),
        canWithdraw: [...row.querySelectorAll('button')].some((button) => button.innerText.trim() === '철회'),
      }));
      const row = { handle, period: squash(read.cells[periodAt] ?? ''), form: squash(read.cells[formAt] ?? '') };
      return read.canWithdraw ? [row] : [];
    }),
  );
  return rows.flat();
}

export async function withdrawLeave(page: Page, doc: MailplugDoc): Promise<SiteResult<null>> {
  const arrival = await arrive(page, MAILPLUG_MY_DOCUMENTS_URL + WAIT_QUERY, () =>
    page.evaluate((query) => document.querySelector(`${query} thead`) !== null, TABLE),
  );
  if (arrival === 'login') return LOGGED_OUT;
  if (arrival === 'timeout') return siteFailed(SLOW_MESSAGE);
  await settle(page);

  const rows = await withdrawableRows(page);
  if (rows === null) return siteFailed(WITHDRAW_CHANGED_MESSAGE);
  const matches = rows.filter((row) => isRowOf(row, doc));
  const target = matches[0];
  if (!target) return siteFailed(WITHDRAW_NOT_FOUND_MESSAGE);
  if (matches.length > 1) return siteFailed(WITHDRAW_UNSURE_MESSAGE);

  const button = await target.handle.evaluateHandle(
    (row) => [...row.querySelectorAll('button')].find((entry) => entry.innerText.trim() === '철회') ?? null,
  );
  await (button.asElement() as ElementHandle<Element> | null)?.click();
  if (!(await waitShown(page, CONFIRM, DIALOG_TIMEOUT_MS))) return siteFailed(WITHDRAW_FAILED_MESSAGE);
  // 다른 확인 창이면 누르지 않는다.
  const question = await textOf(page, CONFIRM);
  if (!question.includes('철회하시겠습니까')) return siteFailed(`메일플러그가 예상과 다른 창을 띄웠습니다: ${brief(question)}`);
  await clickButton(page, CONFIRM, '확인');

  const gone = await waitUntil(
    async () => (await withdrawableRows(page))?.every((row) => !isRowOf(row, doc)) === true,
    DIALOG_TIMEOUT_MS,
  );
  return gone ? siteOk(null) : siteFailed(WITHDRAW_FAILED_MESSAGE);
}
