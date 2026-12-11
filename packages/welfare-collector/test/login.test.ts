import { describe, expect, it } from 'vitest';
import { LoginFailedError, SiteError } from '../src/drivers/wooricard/errors.js';
import { createLoginFlow } from '../src/drivers/wooricard/login.js';
import type { Session } from '../src/drivers/wooricard/session.js';
import type { TransKey } from '../src/drivers/wooricard/transkey.js';

/**
 * 브라우저 없이 로그인 흐름의 "순서와 횟수"만 본다.
 * 페이지에서 실행되는 코드는 돌리지 않고, 세션이 돌려줄 값만 정해 둔다.
 */

const ORIGIN = 'https://pc.wooricard.com';
const LOGIN_URL = `${ORIGIN}/dcpc/yh2/bp/bmm/bmm01/H2BMM201S01.do`;

interface Script {
  /** 로그인 버튼을 누른 뒤의 주소 */
  urlAfterSubmit: string;
  /** 로그인 버튼을 누른 뒤에도 로그인 폼이 있는지 */
  formAfterSubmit: boolean;
  /** 처음 도착한 주소(다른 곳으로 넘겨진 상황을 만들 때 바꾼다) */
  landingUrl?: string;
  /** 아이디를 넣은 직후 화면이 넘어가 버리는 주소 */
  urlAfterUserId?: string;
}

function harness(script: Script) {
  const counts = { navigations: 0, userIdTyped: 0, passwordTyped: 0, submits: 0 };
  let url = 'about:blank';
  let submitted = false;

  const session: Session = {
    evaluate: async <T>(expression: string): Promise<T> => {
      if (expression === 'window.location.href') return url as T;
      return false as T;
    },
    call: async <T>(fnSource: string): Promise<T> => {
      if (fnSource.includes('idSelector')) return (submitted ? script.formAfterSubmit : true) as T;
      if (fnSource.includes('titlebar-close')) return 'none' as T;
      if (fnSource.includes('return el ? el.value')) return 'the-login-id' as T;
      return true as T;
    },
    waitForExpr: async () => false,
    waitForNavigation: async () => undefined,
    navigateTo: async () => {
      counts.navigations += 1;
      url = script.landingUrl ?? LOGIN_URL;
    },
    clickXY: async () => undefined,
    clickSelector: async (selector) => {
      if (selector !== '#doLogin') return;
      counts.submits += 1;
      submitted = true;
      url = script.urlAfterSubmit;
    },
    typeTextInField: async () => {
      counts.userIdTyped += 1;
      if (script.urlAfterUserId) url = script.urlAfterUserId;
    },
    fullPageScreenshot: async () => Buffer.alloc(0),
    sleep: async () => undefined,
    close: async () => undefined,
  };
  const transkey: TransKey = {
    typePassword: async () => {
      counts.passwordTyped += 1;
    },
  };
  const flow = createLoginFlow(session, transkey, { loginUrl: LOGIN_URL, allowedOrigin: ORIGIN });
  return { flow, counts };
}

describe('login flow', () => {
  it('submits exactly once and reports LOGIN_FAILED when the login form is still there', async () => {
    const { flow, counts } = harness({ urlAfterSubmit: `${LOGIN_URL}?fail=1`, formAfterSubmit: true });
    await expect(flow.login('the-login-id', 'pw')).rejects.toBeInstanceOf(LoginFailedError);
    expect(counts).toEqual({ navigations: 1, userIdTyped: 1, passwordTyped: 1, submits: 1 });
  });

  it('submits exactly once on success', async () => {
    const { flow, counts } = harness({ urlAfterSubmit: `${ORIGIN}/dcpc/yh2/main.do`, formAfterSubmit: false });
    await expect(flow.login('the-login-id', 'pw')).resolves.toBeUndefined();
    expect(counts.submits).toBe(1);
    expect(counts.passwordTyped).toBe(1);
  });

  it('does not misread a landing page with "login" in its address as a failed login', async () => {
    const { flow } = harness({ urlAfterSubmit: `${ORIGIN}/dcpc/yh2/loginComplete.do`, formAfterSubmit: false });
    await expect(flow.login('the-login-id', 'pw')).resolves.toBeUndefined();
  });

  it('does not call it LOGIN_FAILED when the screen number remains but the form is gone', async () => {
    const { flow } = harness({ urlAfterSubmit: LOGIN_URL, formAfterSubmit: false });
    await expect(flow.login('the-login-id', 'pw')).resolves.toBeUndefined();
  });

  it('types nothing when the login page is not on the card site', async () => {
    const { flow, counts } = harness({
      landingUrl: 'https://pc.wooricard.com.evil.example/H2BMM201S01.do',
      urlAfterSubmit: LOGIN_URL,
      formAfterSubmit: true,
    });
    await expect(flow.login('the-login-id', 'pw')).rejects.toBeInstanceOf(SiteError);
    expect(counts).toMatchObject({ userIdTyped: 0, passwordTyped: 0, submits: 0 });
  });

  it('refuses plain http even on the right host', async () => {
    const { flow, counts } = harness({
      landingUrl: 'http://pc.wooricard.com/dcpc/yh2/bp/bmm/bmm01/H2BMM201S01.do',
      urlAfterSubmit: LOGIN_URL,
      formAfterSubmit: true,
    });
    await expect(flow.login('the-login-id', 'pw')).rejects.toBeInstanceOf(SiteError);
    expect(counts.passwordTyped).toBe(0);
  });

  it('stops before the password when the page leaves the card site mid-way', async () => {
    const { flow, counts } = harness({
      urlAfterUserId: 'https://evil.example/collect',
      urlAfterSubmit: LOGIN_URL,
      formAfterSubmit: true,
    });
    await expect(flow.login('the-login-id', 'pw')).rejects.toBeInstanceOf(SiteError);
    expect(counts).toMatchObject({ userIdTyped: 1, passwordTyped: 0, submits: 0 });
  });
});
