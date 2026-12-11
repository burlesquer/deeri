// 화면 안에서 도는 함수(evaluate에 넘기는 것)가 DOM 타입을 쓴다. 메인 프로세스에는 DOM이 없으므로 그 함수 밖에서는 쓰지 않는다.
/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import type { ElementHandle, Page } from 'puppeteer-core';

/** 메일플러그 화면을 다루는 작은 도구들. 화면의 글자와 클래스 이름은 메일플러그의 것이다. */
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const POLL_MS = 250;
const BRIEF_MAX = 200;
/** 화면에서 읽은 글을 사용자에게 보여 줄 때는 길이를 자른다. */
export const brief = (value: string): string => (value.length > BRIEF_MAX ? `${value.slice(0, BRIEF_MAX)}…` : value);
export const squash = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** 조건이 참이 될 때까지 기다린다. 시간이 다 되면 false */
export async function waitUntil(check: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // 화면이 넘어가는 중에는 평가가 실패할 수 있다: 다음 차례에 다시 본다.
    if (await check().catch(() => false)) return true;
    if (Date.now() >= deadline) return false;
    await sleep(POLL_MS);
  }
}

const isShown = (page: Page, selector: string): Promise<boolean> =>
  page.evaluate((query) => {
    const element = document.querySelector(query);
    return element instanceof HTMLElement && element.getClientRects().length > 0;
  }, selector);

export const waitShown = (page: Page, selector: string, timeoutMs: number): Promise<boolean> =>
  waitUntil(() => isShown(page, selector), timeoutMs);
export const waitHidden = (page: Page, selector: string, timeoutMs: number): Promise<boolean> =>
  waitUntil(async () => !(await isShown(page, selector)), timeoutMs);

/** scope 안에서 글자가 맞는 첫 버튼. exact가 아니면 그 글자로 시작하는 버튼 */
export async function findButton(page: Page, scope: string, label: string, exact = true): Promise<ElementHandle<Element> | null> {
  const handle = await page.evaluateHandle(
    (query, wanted, whole) => {
      const root = document.querySelector(query);
      const buttons = [...(root?.querySelectorAll('button') ?? [])];
      return (
        buttons.find((button) => {
          const shown = button.innerText.trim();
          return whole ? shown === wanted : shown.startsWith(wanted);
        }) ?? null
      );
    },
    scope,
    label,
    exact,
  );
  return handle.asElement() as ElementHandle<Element> | null;
}

/** 버튼을 눌렀으면 true, 없으면 false */
export async function clickButton(page: Page, scope: string, label: string, exact = true): Promise<boolean> {
  const button = await findButton(page, scope, label, exact);
  if (!button) return false;
  await button.click();
  return true;
}

export const textOf = async (page: Page, selector: string): Promise<string> =>
  squash(await page.$eval(selector, (element) => (element as HTMLElement).innerText).catch(() => ''));

/** 입력칸의 글자를 지우고 새로 친다. */
export async function retype(page: Page, input: ElementHandle<Element>, value: string): Promise<void> {
  await input.click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  if (value) await page.keyboard.type(value);
}
