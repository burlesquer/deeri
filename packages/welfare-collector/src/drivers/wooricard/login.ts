import { LOGIN_PAGE_MARKER } from './constants.js';
import { LoginFailedError, SiteError } from './errors.js';
import { isAllowedOrigin, isLoginPage } from './pageState.js';
import type { Session } from './session.js';
import type { TransKey } from './transkey.js';

const USER_ID_SELECTOR = '#userId';
const PASSWORD_SELECTOR = '#userPwd';
const SUBMIT_SELECTOR = '#doLogin';
const FORM_POLL_COUNT = 20;
const FORM_POLL_INTERVAL_MS = 500;
const POPUP_ROUNDS = 5;
const USER_ID_RECHECKS = 3;
const SUBMIT_NAVIGATION_TIMEOUT_MS = 20_000;
const LEAVE_LOGIN_TIMEOUT_MS = 8_000;

/** 떠 있는 안내 창·레이어를 한 번 훑어 닫는다. 닫은 것이 없으면 'none'. */
const DISMISS_POPUPS_FN = `function() {
  var dismissed = [];
  var selectors = [
    '.ui-dialog:visible .ui-dialog-titlebar-close',
    '.ui-dialog .ui-dialog-titlebar-close',
    '.btn_close',
    '.btn-close',
    '[aria-label="닫기"]',
    '[title="닫기"]',
    '.layer_close',
    '#closeBtn',
    '.close_btn',
    'button.close',
    '.popup_close',
    '.modal_close',
    '.ui-dialog-buttonset button',
    '.wrap_popup .btn_close',
    '.pop_close',
    '.ly_close',
    '#layerClose',
    '.layerClose',
    '[class*="pop"][class*="close"]',
    '[class*="layer"][class*="close"]',
    '[id*="layerClose"]',
  ];
  for (var sel of selectors) {
    try {
      var btns = document.querySelectorAll(sel);
      btns.forEach(function(btn) {
        var rect = btn.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && btn.offsetParent !== null) {
          btn.click();
          dismissed.push(sel);
        }
      });
    } catch(e) {}
  }
  try {
    if (typeof $ !== 'undefined') {
      $('.ui-dialog:visible').each(function() {
        var closeBtn = $(this).find('.ui-dialog-titlebar-close:visible');
        if (closeBtn.length) { closeBtn[0].click(); dismissed.push('jquery-ui-dialog'); }
      });
    }
  } catch(e) {}
  try {
    document.querySelectorAll('dialog[open]').forEach(function(dlg) {
      var btns = dlg.querySelectorAll('button');
      var btn = Array.from(btns).find(function(b) {
        return ['확인', '닫기', 'ok', 'close'].includes(b.textContent.trim().toLowerCase());
      });
      if (!btn && btns.length > 0) btn = btns[0];
      if (btn) { btn.click(); dismissed.push('native-dialog'); }
      else { dlg.close && dlg.close(); dismissed.push('native-dialog-close'); }
    });
  } catch(e) {}
  return dismissed.length > 0 ? dismissed.join(', ') : 'none';
}`;

/** 새로 뜨는 창을 계속 지켜보며 닫는 관찰자. 세션에서 꺼 두었으면(__popupKillerActive) 아무것도 하지 않는다. */
const INJECT_POPUP_KILLER_FN = `function() {
  if (window.__popupKillerActive) return;
  window.__popupKillerActive = true;
  var CLOSE_SELECTORS = [
    '.ui-dialog .ui-dialog-titlebar-close',
    '.btn_close', '.btn-close', '.pop_close', '.ly_close',
    '.wrap_popup .btn_close', '.popup_close', '.modal_close',
    '[class*="pop"][class*="close"]', '[class*="layer"][class*="close"]',
    '[aria-label="닫기"]', '[title="닫기"]', '.layer_close',
    '#closeBtn', '.close_btn', 'button.close', '#layerClose', '.layerClose',
    '[id*="layerClose"]'
  ];
  function tryClose() {
    var closed = false;
    CLOSE_SELECTORS.forEach(function(sel) {
      try {
        var els = document.querySelectorAll(sel);
        els.forEach(function(el) {
          var r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) { el.click(); closed = true; }
        });
      } catch(e) {}
    });
    try {
      var dialogs = document.querySelectorAll('.ui-dialog:not([style*="display: none"])');
      dialogs.forEach(function(d) {
        var btns = d.querySelectorAll('.ui-dialog-buttonset button, .btn_confirm, button');
        if (btns.length > 0) { btns[0].click(); closed = true; }
      });
    } catch(e) {}
    return closed;
  }
  var observer = new MutationObserver(function() {
    setTimeout(tryClose, 300);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  tryClose();
}`;

const HAS_ELEMENT_FN = `function(selector) { return !!document.querySelector(selector); }`;

const HAS_LOGIN_FORM_FN = `function(idSelector, submitSelector) {
  return !!document.querySelector(idSelector) && !!document.querySelector(submitSelector);
}`;

const FIELD_VALUE_FN = `function(selector) {
  var el = document.querySelector(selector);
  return el ? el.value : '';
}`;

/** 보안 키패드를 다루는 동안 아이디 칸이 비워지는 일이 있어 다시 채운다. */
const REFILL_FIELD_FN = `function(selector, text) {
  var el = document.querySelector(selector);
  if (!el) return;
  el.focus();
  var nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  nativeSetter.call(el, text);
  el.dispatchEvent(new Event('input', {bubbles: true}));
  el.dispatchEvent(new Event('change', {bubbles: true}));
  el.blur();
}`;

const CLICK_LOGOUT_FN = `function() {
  var logoutBtns = Array.from(document.querySelectorAll('a, button')).filter(function(el) {
    return el.textContent.includes('로그아웃');
  });
  if (logoutBtns.length > 0) { logoutBtns[0].click(); return true; }
  return false;
}`;

const LEFT_LOGIN_PAGE_EXPR = `location.href.indexOf(${JSON.stringify(LOGIN_PAGE_MARKER)}) === -1`;

export interface LoginFlow {
  /**
   * 로그인한다. 버튼을 누른 뒤에도 로그인 화면이면 LoginFailedError를 던진다.
   * 한 번만 시도한다: 틀린 비밀번호를 되풀이하면 실제 계정이 잠긴다.
   */
  login(loginId: string, password: string): Promise<void>;
  logout(): Promise<void>;
  dismissPopups(): Promise<string>;
  injectPopupKiller(): Promise<void>;
}

export interface LoginFlowOptions {
  loginUrl: string;
  /** 아이디·비밀번호를 넣어도 되는 유일한 출처 */
  allowedOrigin: string;
}

export function createLoginFlow(session: Session, transkey: TransKey, options: LoginFlowOptions): LoginFlow {
  const { loginUrl, allowedOrigin } = options;
  const { evaluate, call, navigateTo, typeTextInField, clickSelector, waitForNavigation, waitForExpr, sleep } =
    session;

  async function dismissPopups(): Promise<string> {
    const result = await call<string>(DISMISS_POPUPS_FN).catch(() => 'eval-error');
    if (result !== 'none') await sleep(600);
    return result;
  }

  async function injectPopupKiller(): Promise<void> {
    await call(INJECT_POPUP_KILLER_FN).catch(() => undefined);
  }

  async function waitForForm(): Promise<void> {
    for (let i = 0; i < FORM_POLL_COUNT; i += 1) {
      const found = await call<boolean>(HAS_ELEMENT_FN, USER_ID_SELECTOR).catch(() => false);
      if (found) return;
      await sleep(FORM_POLL_INTERVAL_MS);
    }
    // 못 찾아도 계속 간다. 정말 없으면 아래 입력 단계에서 실패한다.
  }

  async function clearStartupPopups(): Promise<void> {
    for (let round = 0; round < POPUP_ROUNDS; round += 1) {
      const dismissed = await dismissPopups();
      await sleep(700);
      if (dismissed === 'none' && round >= 1) break;
    }
    await sleep(500);
  }

  async function ensureUserId(loginId: string): Promise<void> {
    for (let attempt = 0; attempt < USER_ID_RECHECKS; attempt += 1) {
      const current = await call<string>(FIELD_VALUE_FN, USER_ID_SELECTOR);
      if (current && current.trim() === loginId) return;
      await call(REFILL_FIELD_FN, USER_ID_SELECTOR, loginId);
      await sleep(300);
    }
  }

  /**
   * 지금 화면이 우리카드가 맞는지 확인한다. 아니면 아무것도 입력하지 않고 멈춘다.
   * 다른 곳으로 넘겨진 화면에 아이디·비밀번호를 치는 일을 막는다.
   */
  async function assertOnCardSite(): Promise<void> {
    const url = await evaluate<string>('window.location.href');
    if (!isAllowedOrigin(url, allowedOrigin)) {
      throw new SiteError('the page is not on the card site - refusing to enter credentials');
    }
  }

  async function login(loginId: string, password: string): Promise<void> {
    await navigateTo(loginUrl);
    await waitForForm();
    await injectPopupKiller();
    await clearStartupPopups();

    await assertOnCardSite();
    await typeTextInField(USER_ID_SELECTOR, loginId);
    await sleep(300);
    await assertOnCardSite();
    await transkey.typePassword(PASSWORD_SELECTOR, password);
    await ensureUserId(loginId);
    await dismissPopups();

    // 로그인은 작업마다 딱 한 번만 누른다. 실패해도 여기로 돌아오지 않는다.
    await assertOnCardSite();
    await clickSelector(SUBMIT_SELECTOR);
    await waitForNavigation(SUBMIT_NAVIGATION_TIMEOUT_MS);
    // 로그인 화면을 떠났는지로 판단한다. 못 떠났으면 아래에서 실패로 처리한다.
    await waitForExpr(LEFT_LOGIN_PAGE_EXPR, { timeout: LEAVE_LOGIN_TIMEOUT_MS });

    await dismissPopups();
    await sleep(500);

    const url = await evaluate<string>('window.location.href');
    const hasLoginForm = await call<boolean>(HAS_LOGIN_FORM_FN, USER_ID_SELECTOR, SUBMIT_SELECTOR);
    if (isLoginPage({ url, hasLoginForm })) throw new LoginFailedError();
  }

  async function logout(): Promise<void> {
    await call(CLICK_LOGOUT_FN).catch(() => undefined);
    await sleep(2000);
  }

  return { login, logout, dismissPopups, injectPopupKiller };
}
