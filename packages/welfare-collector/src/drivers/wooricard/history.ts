import { z } from 'zod';
import {
  matchesCardSuffix,
  pickCardLink,
  pickCardOption,
  type LinkSnapshot,
  type SelectSnapshot,
} from './cardMatch.js';
import { MERCHANT_INFO_PATH } from './constants.js';
import type { DateRange } from './dates.js';
import { embedValue } from './embed.js';
import { CardNotFoundError, SiteError } from './errors.js';
import type { LoginFlow } from './login.js';
import { isAllowedOrigin, isSessionExpiredUrl } from './pageState.js';
import { cleanCategory } from './rows.js';
import type { Session } from './session.js';

const FORM_TIMEOUT_MS = 15_000;
const GRID_CHANGE_TIMEOUT_MS = 12_000;
const EMPTY_GRID_RETRIES = 3;
const EMPTY_GRID_RETRY_DELAY_MS = 3_000;
const POPUP_ROUNDS = 3;
/**
 * 카드를 고른 뒤 조회 전에 두는 대기. 조건 대기로 바꾸지 않는다:
 * 선택이 화면에 반영되기 전에 조회가 나가면 다른 사람의 카드 내역을 읽게 된다.
 * 아래에서 선택 결과를 다시 읽어 확인하지만, 이 대기도 그대로 둔다.
 */
const CARD_SELECT_SETTLE_MS = 1_000;
const CARD_APPLY_SETTLE_MS = 2_000;

const SEARCH_FORM_READY_EXPR = `!!document.querySelector('#btnSearch')`;

const READ_CARD_CHOICES_FN = `function() {
  var selects = Array.from(document.querySelectorAll('select')).map(function(s, selectIndex) {
    return {
      selectIndex: selectIndex,
      options: Array.from(s.options).map(function(o) { return { value: String(o.value), text: String(o.text) }; })
    };
  });
  var links = [];
  Array.from(document.querySelectorAll('a')).forEach(function(a, index) {
    var text = (a.textContent || '').trim();
    if (text && text.length <= 200 && /[0-9]/.test(text)) links.push({ index: index, text: text });
  });
  return { selects: selects, links: links };
}`;

const SELECT_CARD_OPTION_FN = `function(selectIndex, optionIndex, expectedValue) {
  var s = document.querySelectorAll('select')[selectIndex];
  if (!s) return false;
  var opt = s.options[optionIndex];
  if (!opt || String(opt.value) !== expectedValue) return false;
  s.selectedIndex = optionIndex;
  s.dispatchEvent(new Event('change', {bubbles: true}));
  return true;
}`;

const READ_SELECTED_OPTION_FN = `function(selectIndex) {
  var s = document.querySelectorAll('select')[selectIndex];
  if (!s) return null;
  var opt = s.options[s.selectedIndex];
  if (!opt) return null;
  return { value: String(opt.value), text: String(opt.text) };
}`;

const CLICK_CARD_LINK_FN = `function(index, expectedText) {
  var a = document.querySelectorAll('a')[index];
  if (!a || (a.textContent || '').trim() !== expectedText) return false;
  a.click();
  return true;
}`;

/**
 * 링크로만 카드를 고르는 화면에서, "지금 선택됨"을 보여 주는 항목들의 글자.
 * 실제 우리카드 화면은 카드 링크를 누르면 목록이 접히고 #cardNo 에 고른 카드번호(가린 값)가 찍힌다.
 */
const READ_ACTIVE_CARD_TEXTS_FN = `function() {
  var marks = '#cardNo, .on, .active, .selected, .current, [aria-selected="true"], [aria-current]';
  var out = [];
  Array.from(document.querySelectorAll(marks)).forEach(function(el) {
    var text = (el.textContent || '').trim();
    if (text && text.length <= 80) out.push(text);
  });
  return out;
}`;

const SET_DATE_RANGE_FN = `function(startFmt, endFmt, monthLabel) {
  var result = [];

  function setVal(el, val) {
    var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, val);
    el.dispatchEvent(new Event('input', {bubbles:true}));
    el.dispatchEvent(new Event('change', {bubbles:true}));
  }

  var startEl = document.getElementById('inqStaDy8');
  var endEl   = document.getElementById('inqEndDy8');

  if (startEl && startEl.value !== startFmt) { setVal(startEl, startFmt); result.push('start'); }
  if (endEl && endEl.value !== endFmt) { setVal(endEl, endFmt); result.push('end'); }

  if (result.length > 0) return 'set: ' + result.join(', ');
  if (startEl && endEl) return 'already';

  var allEls = Array.from(document.querySelectorAll('a, button, li, option, span'));
  var mEl = allEls.find(function(el) { return el.textContent.trim() === monthLabel; });
  if (mEl) { mEl.click(); return 'fallback: month button'; }
  return 'not found';
}`;

const CLICK_SEARCH_FN = `function() {
  var allBtns = Array.from(document.querySelectorAll('button, a.btn_inquiry, a[class*="inquiry"], a[class*="search"]'));
  var historyBtn = document.querySelector('#btnInquiry, #btnSearch, #searchBtn, #schBtn, button[id*="inq"], button[id*="sch"]');
  if (historyBtn) { historyBtn.click(); return 'by id'; }
  var matchBtns = allBtns.filter(function(b) { return (b.textContent || b.value || '').trim() === '조회'; });
  if (matchBtns.length === 1) { matchBtns[0].click(); return 'only one'; }
  if (matchBtns.length > 1) {
    var dateLabel = Array.from(document.querySelectorAll('*')).find(function(el) { return el.textContent.trim() === '이용기간'; });
    if (dateLabel) {
      var labelRect = dateLabel.getBoundingClientRect();
      var best = null, bestDist = Infinity;
      for (var btn of matchBtns) {
        var rect = btn.getBoundingClientRect();
        var dist = Math.abs(rect.top - labelRect.top) + Math.abs(rect.left - labelRect.left);
        if (rect.top >= labelRect.top - 50 && dist < bestDist) { bestDist = dist; best = btn; }
      }
      if (best) { best.click(); return 'near label'; }
    }
    var last = matchBtns[matchBtns.length - 1];
    last.click();
    return 'last';
  }
  return 'none';
}`;

/** 조회 후 날짜 칸이 다른 값으로 되돌아가 있으면 다시 맞춘다. 고쳤으면 'fixed'로 시작하는 글자를 돌려준다. */
const FIX_DATE_RANGE_FN = `function(startDot, endDot) {
  var startRaw = startDot.replace(/[.]/g, '');
  var endRaw = endDot.replace(/[.]/g, '');
  var changed = [];
  var DOTTED = /^[0-9]{4}[.][0-9]{2}[.][0-9]{2}$/;
  var RAW = /^[0-9]{8}$/;

  var nativeSet = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;

  function trySet(el, dotVal, rawVal) {
    var cur = el.value;
    var newVal = DOTTED.test(cur) ? dotVal : rawVal;
    if (cur === newVal) return false;
    nativeSet.call(el, newVal);
    el.dispatchEvent(new Event('input', {bubbles:true}));
    el.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  }

  var allInputs = Array.from(document.querySelectorAll('input'));
  var dateInputs = allInputs.filter(function(el) {
    var v = el.value || '';
    return DOTTED.test(v) || RAW.test(v);
  });

  if (dateInputs.length >= 2) {
    dateInputs.sort(function(a, b) { return a.value < b.value ? -1 : 1; });
    if (trySet(dateInputs[0], startDot, startRaw)) changed.push('start');
    if (trySet(dateInputs[dateInputs.length-1], endDot, endRaw)) changed.push('end');
    return changed.length > 0 ? 'fixed: ' + changed.join(', ') : 'already correct';
  }

  var label = Array.from(document.querySelectorAll('*')).find(function(el) { return el.textContent.trim() === '이용기간'; });
  if (label) {
    var parent = label;
    for (var i = 0; i < 6; i++) {
      parent = parent.parentElement;
      if (!parent) break;
      var inputs = Array.from(parent.querySelectorAll('input[type=text], input:not([type])'))
        .filter(function(el) { return !el.readOnly && el.id !== '_cmnSearchKeyword'; });
      if (inputs.length >= 2) {
        if (trySet(inputs[0], startDot, startRaw)) changed.push('start');
        if (trySet(inputs[1], endDot, endRaw)) changed.push('end');
        return changed.length > 0 ? 'fixed near label: ' + changed.join(', ') : 'already correct';
      }
    }
  }

  return 'not found';
}`;

const RECLICK_SEARCH_FN = `function() { var b = document.querySelector('#btnSearch'); if (b) b.click(); }`;

/**
 * 조회 응답이 도착했는지 판단하는 지문(줄 수 : 첫 승인번호 : 합계 글자).
 * 조회 전후를 비교한다. 지문이 안 바뀌면 데이터가 그대로라는 뜻이라 옛 값을 읽을 위험이 없다.
 */
const GRID_SIGNATURE_EXPR = `(function(){try{
  var g = window._SBGrid && _SBGrid.getGrid && _SBGrid.getGrid('mainGridId');
  var r = g ? (g._getGridDataAll() || []) : [];
  var a = document.querySelector('#apvAm');
  return r.length + ':' + (r[0] ? r[0].APV_NO_8 : '') + ':' + (a ? a.textContent.trim() : '');
}catch(e){ return 'err'; }})()`;

/** 50건 넘는 달은 기본 50건만 내려온다. 한 번에 보는 건수를 가장 큰 값으로 바꾸고 확인을 누른다. */
const EXPAND_MAX_COUNT_FN = `function() {
  var sel = document.getElementById('maxCount');
  if (!sel) return false;
  var opts = Array.from(sel.options).map(function(o){ return parseInt(o.value, 10) || 0; });
  var max = opts.length ? Math.max.apply(null, opts) : 0;
  var cur = parseInt(sel.value, 10) || 0;
  if (max <= cur) return false;
  var setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  setter.call(sel, String(max));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  var btn = document.getElementById('btnCntView');
  if (!btn) return false;
  btn.click();
  return true;
}`;

/** 화면에 그려진 줄이 아니라 SBGrid 데이터 모델에서 전부 읽는다(가상 스크롤 때문에 DOM에는 일부만 있다). */
const EXTRACT_GRID_FN = `function() {
  try {
    var g = window._SBGrid && window._SBGrid.getGrid && window._SBGrid.getGrid('mainGridId');
    var rows = g ? (g._getGridDataAll() || []) : [];
    return JSON.stringify({ gridFound: !!g, rows: rows });
  } catch (e) { return JSON.stringify({ gridFound: false, rows: [] }); }
}`;

/**
 * 승인번호별 가맹점 상세를 화면 안에서 조회한다(창을 띄우거나 줄을 누르지 않는다).
 * 서버가 요청 모양을 검사하므로 화면이 하는 대로 PRN_NO_13에 가맹점 번호를 채워 보낸다.
 */
const FETCH_MERCHANT_INFO_FN = `async function(apvNos, path) {
  var g = window._SBGrid && window._SBGrid.getGrid && window._SBGrid.getGrid('mainGridId');
  var rows = g ? (g._getGridDataAll() || []) : [];
  var rowMap = {};
  for (var i = 0; i < rows.length; i++) rowMap[rows[i].APV_NO_8] = rows[i];
  var out = {};
  for (var j = 0; j < apvNos.length; j++) {
    var apv = apvNos[j];
    if (!rowMap[apv]) continue;
    var row = Object.assign({}, rowMap[apv]);
    if (row.APV_MCH_NO_9 && !row.PRN_NO_13) row.PRN_NO_13 = row.APV_MCH_NO_9;
    var body = JSON.stringify({ eaiSendVo: { eaiReqMap: JSON.stringify(row) } });
    try {
      var resp = await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'Accept': 'application/json, text/javascript, */*; q=0.01',
          'X-Requested-With': 'XMLHttpRequest',
          'Proworks-Body': 'Y',
          'Proworks-Lang': 'ko'
        },
        body: body,
        credentials: 'include'
      });
      var json = await resp.json();
      var m = json && json.eaiResMap;
      if (m && m.RSP_CD_2 === '00') {
        var category = (m.BZCTG_NO_4 && m.BZCTG_NM) ? (m.BZCTG_NO_4 + '/' + m.BZCTG_NM) : (m.BZCTG_NM || null);
        out[apv] = { status: 'ok', category: category === null ? null : String(category) };
      } else {
        out[apv] = { status: 'unregistered', category: null };
      }
    } catch (e) {
      out[apv] = { status: 'error', category: null };
    }
  }
  return JSON.stringify(out);
}`;

const cardChoicesSchema = z.object({
  selects: z.array(
    z.object({
      selectIndex: z.number().int(),
      options: z.array(z.object({ value: z.string(), text: z.string() })),
    }),
  ),
  links: z.array(z.object({ index: z.number().int(), text: z.string() })),
});

const gridDataSchema = z.object({ gridFound: z.boolean(), rows: z.array(z.unknown()) });

const merchantInfoSchema = z.record(
  z.object({ status: z.enum(['ok', 'unregistered', 'error']), category: z.string().nullable() }),
);

export interface HistoryFetcher {
  /**
   * 내역 화면으로 가서 끝 네 자리 카드를 고르고(확인까지) range 기간을 조회한 뒤,
   * 그리드의 모든 줄을 돌려준다. 조회 결과가 0건이어도 그리드와 조회가 동작했으면 빈 배열이다.
   */
  queryCardHistory(cardSuffix: string, range: DateRange): Promise<unknown[]>;
  /** 승인번호별 업종. 미등록 가맹점이나 조회 실패는 null. 조회 화면에 결과가 떠 있어야 한다. */
  fetchCategories(approvalNos: readonly string[]): Promise<ReadonlyMap<string, string | null>>;
}

export interface HistoryFetcherOptions {
  historyUrl: string;
  /** 내역을 읽어도 되는 유일한 출처 */
  allowedOrigin: string;
}

export function createHistoryFetcher(session: Session, login: LoginFlow, options: HistoryFetcherOptions): HistoryFetcher {
  const { historyUrl, allowedOrigin } = options;
  const { evaluate, call, navigateTo, waitForExpr, sleep } = session;

  function gridSignature(): Promise<string> {
    return evaluate<string>(GRID_SIGNATURE_EXPR).catch(() => 'err');
  }

  /** 지문이 before와 달라질 때까지 기다린다. 끝까지 같으면 결과가 그대로였거나 응답이 늦은 것이다. */
  function waitGridChanged(before: string): Promise<boolean> {
    return waitForExpr(`(${GRID_SIGNATURE_EXPR} !== ${embedValue(before)})`, {
      timeout: GRID_CHANGE_TIMEOUT_MS,
    });
  }

  async function readChoices(): Promise<{ selects: SelectSnapshot[]; links: LinkSnapshot[] }> {
    return cardChoicesSchema.parse(await call(READ_CARD_CHOICES_FN));
  }

  /** 선택 상자에서 카드를 고른다. 고른 select의 순번을 돌려주고, 맞는 옵션이 없으면 null. */
  async function selectCardOption(selects: readonly SelectSnapshot[], cardSuffix: string): Promise<number | null> {
    const pick = pickCardOption(selects, cardSuffix);
    if (pick.kind === 'ambiguous') {
      throw new CardNotFoundError('more than one card option ends with the requested digits');
    }
    if (pick.kind === 'none') return null;
    const applied = await call<boolean>(SELECT_CARD_OPTION_FN, pick.selectIndex, pick.optionIndex, pick.value);
    if (!applied) throw new SiteError('card options changed while selecting');
    return pick.selectIndex;
  }

  /** 카드 링크가 있으면 누른다. 눌렀는지를 돌려준다. */
  async function clickCardLink(links: readonly LinkSnapshot[], cardSuffix: string): Promise<boolean> {
    const pick = pickCardLink(links, cardSuffix);
    if (pick.kind !== 'found') return false;
    return call<boolean>(CLICK_CARD_LINK_FN, pick.index, pick.text);
  }

  /** 고른 카드가 정말 요청한 카드인지 화면에서 다시 읽어 확인한다. */
  async function confirmCardSelected(selectIndex: number | null, cardSuffix: string): Promise<void> {
    if (selectIndex !== null) {
      const selected = await call<{ value: string; text: string } | null>(READ_SELECTED_OPTION_FN, selectIndex);
      const confirmed =
        selected !== null &&
        (matchesCardSuffix(selected.text, cardSuffix) || matchesCardSuffix(selected.value, cardSuffix));
      if (!confirmed) throw new SiteError('the selected card is not the requested card');
      return;
    }
    const activeTexts = z.array(z.string()).parse(await call(READ_ACTIVE_CARD_TEXTS_FN));
    if (!activeTexts.some((text) => matchesCardSuffix(text, cardSuffix))) {
      throw new SiteError('could not confirm that the requested card is selected');
    }
  }

  async function selectCard(cardSuffix: string): Promise<void> {
    const choices = await readChoices();
    const selectIndex = await selectCardOption(choices.selects, cardSuffix);
    await sleep(CARD_SELECT_SETTLE_MS);

    // 선택 상자를 바꾸면 목록이 다시 그려질 수 있으니 링크는 새로 읽는다.
    const links = selectIndex === null ? choices.links : (await readChoices()).links;
    const linkClicked = await clickCardLink(links, cardSuffix);
    if (selectIndex === null && !linkClicked) {
      throw new CardNotFoundError('no card ends with the requested digits');
    }
    await sleep(CARD_APPLY_SETTLE_MS);

    await confirmCardSelected(selectIndex, cardSuffix);
  }

  async function search(range: DateRange): Promise<void> {
    await call(SET_DATE_RANGE_FN, range.dateStart, range.dateEnd, range.monthLabel);
    await sleep(500);

    const before = await gridSignature();
    const clicked = await call<string>(CLICK_SEARCH_FN);
    if (clicked === 'none') throw new SiteError('search button not found on the history page');
    await waitGridChanged(before);

    const fixed = await call<string>(FIX_DATE_RANGE_FN, range.dateStart, range.dateEnd).catch(() => 'error');
    if (fixed.startsWith('fixed')) {
      await sleep(500);
      const beforeRetry = await gridSignature();
      await call(RECLICK_SEARCH_FN);
      await waitGridChanged(beforeRetry);
    }
  }

  async function extractGrid(): Promise<{ gridFound: boolean; rows: unknown[] }> {
    return gridDataSchema.parse(JSON.parse(await call<string>(EXTRACT_GRID_FN)));
  }

  async function queryCardHistory(cardSuffix: string, range: DateRange): Promise<unknown[]> {
    await navigateTo(historyUrl);
    // 조회 폼이 올라왔는지로 판단한다. 못 봐도 계속 가고, 정말 없으면 조회 버튼 단계에서 실패한다.
    await waitForExpr(SEARCH_FORM_READY_EXPR, { timeout: FORM_TIMEOUT_MS });
    await login.injectPopupKiller();
    await sleep(500);

    const landedOn = await evaluate<string>('window.location.href');
    if (!isAllowedOrigin(landedOn, allowedOrigin)) {
      throw new SiteError('the history page is not on the card site');
    }
    if (isSessionExpiredUrl(landedOn)) {
      throw new SiteError('redirected to the login page - session expired');
    }

    await selectCard(cardSuffix);
    await search(range);

    for (let round = 0; round < POPUP_ROUNDS; round += 1) {
      const dismissed = await login.dismissPopups();
      await sleep(500);
      if (dismissed === 'none') break;
    }

    let data = await extractGrid();
    for (let retry = 0; retry < EMPTY_GRID_RETRIES && data.rows.length === 0; retry += 1) {
      await login.dismissPopups();
      await sleep(EMPTY_GRID_RETRY_DELAY_MS);
      data = await extractGrid();
    }

    const beforeExpand = await gridSignature();
    if (await call<boolean>(EXPAND_MAX_COUNT_FN)) {
      // 50건 제한을 풀면 줄 수가 늘어난다. 지문이 바뀌는 것을 보고 다시 읽는다.
      await waitGridChanged(beforeExpand);
      data = await extractGrid();
    }

    if (!data.gridFound) throw new SiteError('history grid not found');
    return data.rows;
  }

  async function fetchCategories(approvalNos: readonly string[]): Promise<ReadonlyMap<string, string | null>> {
    if (approvalNos.length === 0) return new Map();
    const raw = await call<string>(FETCH_MERCHANT_INFO_FN, [...approvalNos], MERCHANT_INFO_PATH);
    const fetched = merchantInfoSchema.parse(JSON.parse(raw));
    return new Map(Object.entries(fetched).map(([approvalNo, info]) => [approvalNo, cleanCategory(info.category)]));
  }

  return { queryCardHistory, fetchCategories };
}
