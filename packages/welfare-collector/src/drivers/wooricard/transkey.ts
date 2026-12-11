import type { Session } from './session.js';
import {
  findKeyForChar,
  findKeyLoosely,
  findShiftedKey,
  isClickOk,
  requiredMode,
  SHIFT_NUM_MAP,
  type TransKeyKey,
} from './transkeyLabels.js';

/**
 * 우리카드 보안 키패드(TransKey)로 비밀번호를 넣는다.
 *
 * 키패드는 키를 하나 누를 때마다 배열이 섞이므로, 누를 때마다 배열을 다시 읽는다.
 * 페이지에서 실행하는 코드는 모두 아래의 상수 함수이고, 글자·라벨·번호는 인자(데이터)로만 넘긴다.
 * 비밀번호나 그 글자, 길이는 어디에도 기록하지 않는다.
 */

const KEYPAD_POLL_COUNT = 20;
const KEYPAD_POLL_INTERVAL_MS = 500;
const KEYPAD_MIN_WIDTH = 100;
const CAP_ATTEMPTS = 3;
const REREAD_ATTEMPTS = 3;

const HIDE_KEYPAD_FN = `function() {
  try {
    if (window.transkey && transkey.userPwd && transkey.userPwd.allocate) {
      transkey.userPwd.allocate = false;
      var md = transkey.userPwd.mainDiv;
      if (md) md.style.display = 'none';
    }
  } catch(e) {}
}`;

const CLICK_KEYPAD_BUTTON_FN = `function() {
  var btns = document.querySelectorAll('button');
  var kbBtn = Array.from(btns).find(function(b) { return b.textContent.trim() === '보안키패드'; });
  if (kbBtn) { kbBtn.click(); return true; }
  return false;
}`;

const KEYPAD_STATUS_FN = `function() {
  try {
    var tkObj = transkey.userPwd;
    var mainDiv = tkObj.mainDiv;
    var rect = mainDiv ? mainDiv.getBoundingClientRect() : null;
    return {allocated: !!tkObj.allocate, width: rect ? rect.width : 0};
  } catch(e) { return {allocated: false, width: 0}; }
}`;

const READ_LAYOUT_FN = `function() {
  var mainDiv = window.transkey && transkey.userPwd && transkey.userPwd.mainDiv;
  if (!mainDiv) return null;
  var rect = mainDiv.getBoundingClientRect();
  if (rect.width < 100) return null;
  return Array.from(mainDiv.querySelectorAll('[role="button"]')).map(function(el) {
    var r = el.getBoundingClientRect();
    var oc = el.getAttribute('onclick') || '';
    var m = oc.match(/tk[.]start[(]event,([0-9]+)[)]/);
    return {
      index: m ? parseInt(m[1], 10) : -1,
      label: el.getAttribute('aria-label') || el.textContent.trim() || '',
      x: Math.round(r.x + r.width / 2),
      y: Math.round(r.y + r.height / 2)
    };
  }).filter(function(k) { return k.index >= 0 || k.label; });
}`;

const CLICK_BY_INDEX_FN = `function(index) {
  try {
    if (!window.transkey || !transkey.userPwd) return 'no-transkey';
    var mainDiv = transkey.userPwd.mainDiv;
    if (!mainDiv) return 'no-mainDiv';
    var btns = Array.from(mainDiv.querySelectorAll('[role="button"]'));
    for (var i = 0; i < btns.length; i++) {
      var oc = btns[i].getAttribute('onclick') || '';
      if (oc.indexOf('tk.start(event,' + index + ')') !== -1) {
        btns[i].click();
        return 'ok:index';
      }
    }
    return 'not-found';
  } catch(e) { return 'error'; }
}`;

const CLICK_BY_LABEL_FN = `function(label) {
  try {
    if (!window.transkey || !transkey.userPwd) return 'no-transkey';
    var mainDiv = transkey.userPwd.mainDiv;
    if (!mainDiv) return 'no-mainDiv';
    var labelLower = String(label).toLowerCase();
    var btns = Array.from(mainDiv.querySelectorAll('[role="button"]'));
    for (var i = 0; i < btns.length; i++) {
      var lbl = (btns[i].getAttribute('aria-label') || btns[i].textContent.trim() || '').toLowerCase();
      if (lbl === labelLower) {
        btns[i].click();
        return 'ok:label';
      }
    }
    return 'not-found';
  } catch(e) { return 'error'; }
}`;

/** tk.cap()으로 쉬프트를 켠다. 끝난 뒤의 keyType을 돌려준다. */
const CAP_ON_FN = `function() {
  try {
    if (!tk.now && transkey.userPwd) tk.now = transkey.userPwd;
    if (!tk.now) return 'err';
    if (tk.now.keyType !== 'upper') tk.cap();
    return tk.now.keyType;
  } catch(e) { return 'err'; }
}`;

const CAP_OFF_FN = `function() {
  try {
    if (!tk.now && transkey.userPwd) tk.now = transkey.userPwd;
    if (tk.now && tk.now.keyType === 'upper') tk.cap();
  } catch(e) {}
}`;

const FORCE_LOWER_FN = `function() {
  try { if (window.transkey && transkey.userPwd) transkey.userPwd.keyType = 'lower'; } catch(e) {}
}`;

const KEY_TYPE_FN = `function() {
  return (window.transkey && transkey.userPwd && transkey.userPwd.keyType) || 'lower';
}`;

/** 쉬프트 키는 저장해 둔 배열을 믿지 않고 지금 화면에서 찾아 누른다. */
const CLICK_SHIFT_LIVE_FN = `function() {
  var mainDiv = window.transkey && transkey.userPwd && transkey.userPwd.mainDiv;
  if (!mainDiv) return false;
  var btns = Array.from(mainDiv.querySelectorAll('[role="button"]'));
  var shiftBtn = btns.find(function(b) {
    var lbl = (b.getAttribute('aria-label') || '').trim();
    return lbl === '왼쪽 쉬프트' || lbl === '오른쪽 쉬프트' || lbl.toLowerCase().includes('shift');
  });
  if (!shiftBtn) return false;
  shiftBtn.click();
  return true;
}`;

const FIND_BY_TEXT_FN = `function(target) {
  var mainDiv = window.transkey && transkey.userPwd && transkey.userPwd.mainDiv;
  if (!mainDiv) return null;
  var btns = Array.from(mainDiv.querySelectorAll('[role="button"]'));
  var btn = btns.find(function(b) { return b.textContent.trim() === target; });
  if (!btn) return null;
  var r = btn.getBoundingClientRect();
  return { index: -1, label: target, x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
}`;

const FIND_SHIFTED_IN_DOM_FN = `function(target, base) {
  var mainDiv = window.transkey && transkey.userPwd && transkey.userPwd.mainDiv;
  if (!mainDiv) return null;
  var btns = Array.from(mainDiv.querySelectorAll('[role="button"]'));
  var btn = btns.find(function(b) { return b.innerText.trim() === target || b.innerText.trim() === base; });
  if (!btn) btn = btns.find(function(b) {
    var lbl = b.getAttribute('aria-label') || '';
    return (target && lbl.includes(target)) || lbl.includes(base);
  });
  if (!btn) return null;
  var r = btn.getBoundingClientRect();
  if (r.width < 1) return null;
  return {
    index: -1,
    label: btn.getAttribute('aria-label') || btn.innerText.trim(),
    x: Math.round(r.x + r.width/2),
    y: Math.round(r.y + r.height/2)
  };
}`;

const OPEN_SPECIAL_TAB_FN = `function() {
  var mainDiv = window.transkey && transkey.userPwd && transkey.userPwd.mainDiv;
  if (!mainDiv) return false;
  var btns = Array.from(mainDiv.querySelectorAll('[role="button"], button, a, span'));
  var tabBtn = btns.find(function(b) {
    var lbl = (b.getAttribute('aria-label') || b.textContent.trim() || '').toLowerCase();
    if (lbl === '어금기호' || lbl === '기호' || lbl === '백틱') return false;
    return (lbl.includes('특수') && !lbl.includes('어금')) ||
           lbl === '!@#' || lbl === '#!1' || lbl === '!#1' ||
           lbl === 'symbol' || lbl === 'special';
  });
  if (!tabBtn) {
    tabBtn = btns.find(function(b) {
      var oc = (b.getAttribute('onclick') || '');
      return oc.length > 0 && !oc.includes('tk.start') &&
             (oc.includes('special') || oc.includes('symbol') || oc.includes('num'));
    });
  }
  if (!tabBtn) return false;
  tabBtn.click();
  return true;
}`;

const BACK_TO_LETTERS_FN = `function() {
  var mainDiv = window.transkey && transkey.userPwd && transkey.userPwd.mainDiv;
  if (!mainDiv) return false;
  var btns = Array.from(mainDiv.querySelectorAll('[role="button"]'));
  var alphaBtn = btns.find(function(b) {
    var lbl = (b.getAttribute('aria-label') || '').toLowerCase();
    return lbl === 'abc' || lbl.includes('영문') || lbl.includes('알파벳') || lbl === '가나다';
  });
  if (alphaBtn) { alphaBtn.click(); return true; }
  return false;
}`;

const CLICK_CONFIRM_FN = `function() {
  var mainDiv = window.transkey && transkey.userPwd && transkey.userPwd.mainDiv;
  if (!mainDiv) return false;
  var btns = Array.from(mainDiv.querySelectorAll('[role="button"]'));
  var confirmBtn = btns.find(function(b) {
    return ['완료', '확인', 'done', 'ok'].includes((b.getAttribute('aria-label') || '').toLowerCase());
  });
  if (confirmBtn) { confirmBtn.click(); return true; }
  return false;
}`;

export interface TransKey {
  /** 비밀번호 입력 칸(inputSelector)의 보안 키패드를 열어 password를 누르고 확인까지 누른다. */
  typePassword(inputSelector: string, password: string): Promise<void>;
}

export function createTransKey(session: Session): TransKey {
  const { call, clickXY, clickSelector, sleep } = session;

  /** 지금 화면의 키 배열. 키를 누를 때마다 새로 읽어 통째로 바꾼다. */
  let keys: readonly TransKeyKey[] = [];

  function readLayout(): Promise<TransKeyKey[] | null> {
    return call<TransKeyKey[] | null>(READ_LAYOUT_FN);
  }

  async function refreshLayout(): Promise<void> {
    const fresh = await readLayout();
    if (fresh) keys = fresh;
  }

  async function clickKey(key: TransKeyKey, fallbackLabel: string): Promise<void> {
    const result =
      key.index >= 0
        ? await call<string>(CLICK_BY_INDEX_FN, key.index)
        : await call<string>(CLICK_BY_LABEL_FN, key.label || fallbackLabel);
    // 페이지 안에서 누르지 못했으면 좌표로 직접 누른다.
    if (!isClickOk(result)) await clickXY(key.x, key.y);
  }

  async function openKeypad(inputSelector: string): Promise<void> {
    await call(HIDE_KEYPAD_FN).catch(() => undefined);
    await sleep(400);

    const opened = await call<boolean>(CLICK_KEYPAD_BUTTON_FN);
    if (!opened) await clickSelector(inputSelector);

    for (let i = 0; i < KEYPAD_POLL_COUNT; i += 1) {
      const status = await call<{ allocated: boolean; width: number }>(KEYPAD_STATUS_FN);
      if (status.allocated && status.width > KEYPAD_MIN_WIDTH) return;
      await sleep(KEYPAD_POLL_INTERVAL_MS);
    }
    throw new Error('TransKey keyboard failed to allocate');
  }

  /** 쉬프트 상태를 want에 맞춘다. 이미 맞으면 아무것도 하지 않는다. */
  async function ensureMode(want: 'upper' | 'lower'): Promise<void> {
    const current = await call<string>(KEY_TYPE_FN).catch(() => 'lower');
    const isUpper = current === 'upper';
    if (isUpper === (want === 'upper')) return;
    const clicked = await call<boolean>(CLICK_SHIFT_LIVE_FN).catch(() => false);
    if (!clicked) return;
    await sleep(400);
    await refreshLayout();
  }

  /** tk.cap()으로 쉬프트를 켜고 baseChar 자리(= targetChar)를 누른다. */
  async function clickShiftChar(baseChar: string, targetChar: string): Promise<void> {
    let keyType = 'not_tried';
    for (let attempt = 0; attempt < CAP_ATTEMPTS; attempt += 1) {
      keyType = await call<string>(CAP_ON_FN);
      if (keyType === 'upper') break;
      await sleep(500);
    }
    if (keyType !== 'upper') throw new Error('tk.cap() failed to activate shift');
    await sleep(300);

    const shifted = (await readLayout()) ?? [];
    const key =
      findShiftedKey(keys, shifted, baseChar, targetChar) ??
      (await call<TransKeyKey | null>(FIND_SHIFTED_IN_DOM_FN, targetChar, baseChar).catch(() => null));
    if (!key) throw new Error('Cannot find the shifted key for a password character');
    await clickKey(key, baseChar);
    await sleep(200);
  }

  async function resetShiftAfterSymbol(): Promise<void> {
    await sleep(300);
    for (let attempt = 0; attempt < CAP_ATTEMPTS; attempt += 1) {
      const keyType = await call<string>(KEY_TYPE_FN).catch(() => null);
      if (keyType !== 'upper') break;
      await call(CAP_OFF_FN).catch(() => undefined);
      await sleep(400);
    }
    await call(FORCE_LOWER_FN).catch(() => undefined);
    await refreshLayout();
  }

  /**
   * 지금 배열에 없는 숫자 줄 기호를 넣어 본다.
   * 쉬프트+숫자로 눌렀으면 'typed', 특수문자 탭에서 키를 찾았으면 그 키, 둘 다 안 되면 null.
   */
  async function resolveSymbol(char: string, baseChar: string): Promise<'typed' | TransKeyKey | null> {
    try {
      await clickShiftChar(baseChar, char);
      await resetShiftAfterSymbol();
      return 'typed';
    } catch {
      await call(CAP_OFF_FN).catch(() => undefined);
      await sleep(400);
      await refreshLayout();
    }
    const switched = await call<boolean>(OPEN_SPECIAL_TAB_FN).catch(() => false);
    if (!switched) return null;
    await sleep(600);
    await refreshLayout();
    return findKeyLoosely(keys, char);
  }

  async function rereadUntilFound(char: string): Promise<TransKeyKey | null> {
    for (let attempt = 0; attempt < REREAD_ATTEMPTS; attempt += 1) {
      await sleep(600);
      await refreshLayout();
      const key = findKeyForChar(keys, char);
      if (key) return key;
    }
    return null;
  }

  async function typeChar(char: string): Promise<void> {
    const mode = requiredMode(char);
    if (mode !== 'any') await ensureMode(mode);

    let key =
      findKeyForChar(keys, char) ?? (await call<TransKeyKey | null>(FIND_BY_TEXT_FN, char).catch(() => null));
    let inSpecialTab = false;

    const baseChar = SHIFT_NUM_MAP[char];
    if (!key && baseChar !== undefined) {
      const resolved = await resolveSymbol(char, baseChar);
      if (resolved === 'typed') return;
      key = resolved;
      inSpecialTab = resolved !== null;
    }
    key ??= await rereadUntilFound(char);
    if (!key) throw new Error('Cannot find a key for a password character');

    await clickKey(key, char);
    await sleep(250);

    if (inSpecialTab) {
      await call(BACK_TO_LETTERS_FN);
      await sleep(400);
    }
  }

  async function typePassword(inputSelector: string, password: string): Promise<void> {
    await openKeypad(inputSelector);
    keys = (await readLayout()) ?? [];

    const chars = [...password];
    for (const [position, char] of chars.entries()) {
      await typeChar(char);
      // 키를 누르면 배열이 섞인다. 다음 글자를 위해 다시 읽는다.
      if (position < chars.length - 1) await refreshLayout();
    }

    await call(CLICK_CONFIRM_FN);
    await sleep(500);
  }

  return { typePassword };
}
