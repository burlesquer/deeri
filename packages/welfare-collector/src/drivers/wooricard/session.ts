import type { Browser, CDPSession, Page } from 'puppeteer-core';
import {
  ACCEPT_LANGUAGE,
  LAUNCH_ARGS,
  SECURITY_REDIRECT_MARKER,
  USER_AGENT,
  VIEWPORT,
} from './constants.js';
import { buildCall, type JsonValue } from './embed.js';

export type Sleep = (ms: number) => Promise<void>;

export interface WaitOptions {
  timeout?: number;
  interval?: number;
}

/** 브라우저 탭 하나. 로그인·조회 흐름은 이 인터페이스만 쓴다. */
export interface Session {
  /** 상수 표현식을 페이지에서 실행한다. 밖에서 받은 값을 넣어야 하면 call을 쓴다. */
  evaluate<T = unknown>(expression: string): Promise<T>;
  /** 함수 소스(상수)에 인자를 데이터로 넘겨 페이지에서 실행한다. */
  call<T = unknown>(fnSource: string, ...args: JsonValue[]): Promise<T>;
  /** 조건이 참이 될 때까지 기다린다. 시간 안에 못 보면 false를 돌려주고, 판단은 호출한 쪽이 한다. */
  waitForExpr(expression: string, options?: WaitOptions): Promise<boolean>;
  waitForNavigation(timeout?: number): Promise<void>;
  navigateTo(url: string): Promise<void>;
  clickXY(x: number, y: number): Promise<void>;
  clickSelector(selector: string): Promise<void>;
  typeTextInField(selector: string, text: string): Promise<void>;
  fullPageScreenshot(): Promise<Buffer>;
  sleep: Sleep;
  /** 브라우저를 닫는다. 여러 번 불러도 된다. */
  close(): Promise<void>;
}

export interface SessionOptions {
  /** 이 PC에 설치된 Chrome 실행 파일 */
  executablePath: string;
  /** 이 작업만 쓰는 빈 프로필 폴더. 지우는 것은 만든 쪽의 몫이다. */
  userDataDir: string;
  /**
   * 팝업을 계속 지켜보며 닫는 관찰자를 끈다. 운영에서는 항상 끈다:
   * 관찰자가 가맹점 상세 창까지 닫아 버리기 때문이다. 필요한 곳에서 직접 닫는 것은 그대로 동작한다.
   */
  disablePopupKiller?: boolean;
  /**
   * 사이트가 띄운 alert/confirm의 글자. 닫기 전에 알려 준다.
   * 로그인 거절 안내처럼 사이트가 쓴 글자만 오고, 우리가 넣은 값(아이디·비밀번호)은 오지 않는다.
   */
  onDialog?: (message: string) => void;
  /** 테스트에서 대기 시간을 줄일 때만 바꾼다. */
  sleep?: Sleep;
  /** 경과 시간을 재는 시계(ms). sleep을 줄였으면 같은 비율로 빠른 시계를 함께 준다. */
  now?: () => number;
}

const DEFAULT_WAIT_TIMEOUT_MS = 15_000;
const DEFAULT_WAIT_INTERVAL_MS = 250;
const DEFAULT_NAVIGATION_TIMEOUT_MS = 20_000;
/** 브라우저가 스스로 닫히기를 기다려 주는 시간. 넘기면 프로세스를 끝낸다. */
const CLOSE_LIMIT_MS = 5_000;

/**
 * 모든 문서가 뜨기 전에 실행되는 스크립트.
 * 보안 프로그램(Veraport) 설치 확인 함수와 IPinside 설치 쿠키를 "설치됨"으로 보이게 한다.
 */
const SECURITY_STUB_SCRIPT = `
  window.vp_checkVp20Install = function() { return true; };
  window.vp_isUse = function() { return true; };
  try {
    var _origCookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
    if (_origCookieDesc && _origCookieDesc.get) {
      Object.defineProperty(document, 'cookie', {
        get() {
          var c = _origCookieDesc.get.call(document);
          if (!c.includes('IPinside6.isInstalled=YES')) {
            c = 'com.interezen.IPinside6.isInstalled=YES; ' + c;
          }
          return c;
        },
        set(v) { _origCookieDesc.set.call(document, v); },
        configurable: true
      });
    }
  } catch(e) {}
`;

const DISABLE_POPUP_KILLER_SCRIPT = 'window.__popupKillerActive = true;';

const CENTER_OF_SELECTOR_FN = `function(selector) {
  var el = document.querySelector(selector);
  if (!el) return null;
  var rect = el.getBoundingClientRect();
  return {x: Math.round(rect.left + rect.width/2), y: Math.round(rect.top + rect.height/2)};
}`;

const SET_FIELD_VALUE_FN = `function(selector, text) {
  var el = document.querySelector(selector);
  if (!el) return false;
  el.focus();
  var nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  nativeSetter.call(el, text);
  el.dispatchEvent(new Event('input', {bubbles: true}));
  el.dispatchEvent(new Event('change', {bubbles: true}));
  return el.value;
}`;

const CLEAR_FIELD_FN = `function(selector) {
  var el = document.querySelector(selector);
  if (el) { el.focus(); el.value = ''; }
}`;

export const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 보안 안내 화면으로 가는 문서 요청만 끊고 나머지는 그대로 보낸다. */
async function interceptSecurityRedirect(cdp: CDPSession): Promise<void> {
  await cdp.send('Fetch.enable', { patterns: [{ resourceType: 'Document' }] });
  cdp.on('Fetch.requestPaused', (event) => {
    const blocked = event.request.url.includes(SECURITY_REDIRECT_MARKER);
    const settle = blocked
      ? cdp.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Aborted' })
      : cdp.send('Fetch.continueRequest', { requestId: event.requestId });
    // 요청이 이미 닫혔을 수 있다. 그때는 할 일이 없다.
    settle.catch(() => undefined);
  });
}

async function preparePage(page: Page, options: SessionOptions): Promise<void> {
  if (options.disablePopupKiller) {
    await page.evaluateOnNewDocument(DISABLE_POPUP_KILLER_SCRIPT);
  }
  await page.setUserAgent(USER_AGENT);
  await page.setExtraHTTPHeaders({ 'Accept-Language': ACCEPT_LANGUAGE });
  await page.evaluateOnNewDocument(SECURITY_STUB_SCRIPT);
  // alert/confirm이 떠 있으면 페이지가 멈춰 작업 전체가 시간 초과까지 묶인다.
  // 닫기만 한다(confirm은 "취소"). 내용은 듣는 쪽이 있을 때만 넘긴다.
  page.on('dialog', (dialog) => {
    options.onDialog?.(dialog.message());
    dialog.dismiss().catch(() => undefined);
  });
}

function createSession(browser: Browser, page: Page, cdp: CDPSession, sleep: Sleep, now: () => number): Session {
  let closing: Promise<void> | null = null;

  async function evaluate<T = unknown>(expression: string): Promise<T> {
    const response = await cdp.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.exceptionDetails) {
      const details = response.exceptionDetails;
      // 표현식 소스는 넣지 않는다. 엔진이 알려 준 오류 문구만 쓴다.
      throw new Error(details.exception?.description?.split('\n')[0] ?? details.text);
    }
    return response.result.value as T;
  }

  function call<T = unknown>(fnSource: string, ...args: JsonValue[]): Promise<T> {
    return evaluate<T>(buildCall(fnSource, args));
  }

  async function waitForExpr(expression: string, options: WaitOptions = {}): Promise<boolean> {
    const { timeout = DEFAULT_WAIT_TIMEOUT_MS, interval = DEFAULT_WAIT_INTERVAL_MS } = options;
    const startedAt = now();
    while (now() - startedAt < timeout) {
      const satisfied = await evaluate<unknown>(expression).catch(() => false);
      if (satisfied) return true;
      await sleep(interval);
    }
    return false;
  }

  async function waitForNavigation(timeout: number = DEFAULT_NAVIGATION_TIMEOUT_MS): Promise<void> {
    const startTime = now();
    const startUrl = await evaluate<string>('window.location.href').catch(() => '');
    await sleep(3000);
    while (now() - startTime < timeout) {
      const curUrl = await evaluate<string>('window.location.href').catch(() => '');
      const readyState = await evaluate<string>('document.readyState').catch(() => 'complete');
      if (readyState === 'complete' && (curUrl !== startUrl || now() - startTime > 5000)) {
        await sleep(1500);
        return;
      }
      await sleep(500);
    }
  }

  async function navigateTo(url: string): Promise<void> {
    await cdp.send('Page.navigate', { url });
    await waitForNavigation();
    await sleep(1500);
  }

  async function clickXY(x: number, y: number): Promise<void> {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await sleep(30);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(100);
  }

  async function clickSelector(selector: string): Promise<void> {
    const box = await call<{ x: number; y: number } | null>(CENTER_OF_SELECTOR_FN, selector);
    if (!box) throw new Error(`Not found: ${selector}`);
    await clickXY(box.x, box.y);
    await sleep(200);
  }

  async function typeTextInField(selector: string, text: string): Promise<void> {
    const applied = await call<string | false>(SET_FIELD_VALUE_FN, selector, text);
    if (applied !== text) {
      // 값 직접 넣기가 안 먹으면 한 글자씩 키 입력으로 넣는다.
      await call(CLEAR_FIELD_FN, selector);
      await sleep(100);
      for (const char of text) {
        await cdp.send('Input.dispatchKeyEvent', { type: 'char', text: char });
        await sleep(50);
      }
    }
    await sleep(100);
  }

  async function fullPageScreenshot(): Promise<Buffer> {
    return Buffer.from(await page.screenshot({ fullPage: true, type: 'png' }));
  }

  async function closeBrowser(): Promise<void> {
    const child = browser.process();
    let timer: NodeJS.Timeout | undefined;
    const stuck = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('browser did not close in time')), CLOSE_LIMIT_MS);
    });
    try {
      await Promise.race([browser.close(), stuck]);
    } catch {
      // 정상 종료가 안 되면 프로세스를 직접 끝낸다. 브라우저를 남기지 않는 것이 목적이다.
      child?.kill('SIGKILL');
    } finally {
      clearTimeout(timer);
    }
  }

  /** 여러 곳(작업 종료, 시간 초과, 서버 종료)에서 불러도 한 번만 닫고, 모두 같은 완료를 기다린다. */
  function close(): Promise<void> {
    closing ??= closeBrowser();
    return closing;
  }

  return {
    evaluate,
    call,
    waitForExpr,
    waitForNavigation,
    navigateTo,
    clickXY,
    clickSelector,
    typeTextInField,
    fullPageScreenshot,
    sleep,
    close,
  };
}

/** 새 브라우저를 띄우고 우리카드용으로 준비된 탭 하나를 돌려준다. */
export async function openSession(options: SessionOptions): Promise<Session> {
  // puppeteer-core는 수집할 때에야 읽는다: 앱을 켤 때 읽으면 그만큼 늦게 켜지고 메모리를 더 쓴다.
  const { launch } = await import('puppeteer-core');
  const browser = await launch({
    // puppeteer 22의 true는 새 헤드리스 모드(--headless=new)다.
    headless: true,
    executablePath: options.executablePath,
    userDataDir: options.userDataDir,
    args: [...LAUNCH_ARGS],
    defaultViewport: { ...VIEWPORT },
  });
  try {
    const page = await browser.newPage();
    const cdp = await page.createCDPSession();
    await preparePage(page, options);
    await interceptSecurityRedirect(cdp);
    return createSession(browser, page, cdp, options.sleep ?? defaultSleep, options.now ?? Date.now);
  } catch (error) {
    await browser.close().catch(() => undefined);
    throw error;
  }
}
