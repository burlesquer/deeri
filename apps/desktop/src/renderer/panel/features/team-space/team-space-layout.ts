import { TEAM_SPACE_LIMITS } from '@deeri/shared';
import { CAL_DAY_HEIGHT_PX } from '../../../shared/calendar/month-grid';
import { ERROR_NOTICE_ALLOWANCE, PANEL_CHROME_HEIGHT, PANEL_MAX_HEIGHT } from '../team/team-layout';

/**
 * 팀 게시판·일정 화면의 높이 예산. (순수 계산)
 * 패널 창은 800px을 넘지 못하고 이 화면들에는 스크롤이 생겨서는 안 되므로, 글자 수 제한(TEAM_SPACE_LIMITS)이 만드는
 * 가장 긴 경우가 한 화면에 들어가는지 여기서 계산한다. 값은 team-space.css / team.css / ui.css / welfare.css / calendar.css의 치수와 같아야 한다.
 */
export const CONTENT_MAX_HEIGHT = PANEL_MAX_HEIGHT - PANEL_CHROME_HEIGHT;
export { ERROR_NOTICE_ALLOWANCE };

/** 패널 본문의 폭: 창 460 - 테두리 3×2 - 본문 여백 24×2 */
export const CONTENT_WIDTH = 406;
/** Galmuri14(15px)와 Galmuri11(12px)에서 가장 넓은 글자의 폭(한글 한 자). 글꼴의 BDF에서 확인한 값이다. */
export const BODY_GLYPH_MAX = 15;
export const SMALL_GLYPH = 12;
/** 글 내용과 입력칸의 한 줄 높이(px). team-space.css의 --space-text-line과 같다. */
export const TEXT_LINE_HEIGHT = 21;
/** 본문 글꼴 한 줄(line-height 1.5) */
const BODY_LINE = 22.5;
const SMALL_LINE = 18;

const GAP = 8;
const BORDER = 3;
/** 목록 제목 줄(22)과 목록 사이 간격(4) */
const LIST_HEAD = 26;
/** 팀원 줄 모양의 한 줄 */
const MEMBER_ROW = 52;
/** 작은 버튼 32 + 그림자 3 */
const SMALL_BUTTON_ROW = 35;
/** 보통 버튼 44 + 그림자 3 */
const BUTTON_ROW = 47;
/** 제목 상자(team-head): 테두리 6 + 여백 24 + 그림자 자리 4 */
const HEAD_CHROME = 34;

/** 한 줄에 들어가는 글자 수(가장 넓은 글자 기준) */
export const charsPerLine = (width: number, glyph: number = BODY_GLYPH_MAX): number => Math.floor(width / glyph);

/**
 * 글자 수와 줄 수 제한 안에서 나올 수 있는 가장 많은 화면 줄 수.
 * 줄바꿈도 한 글자로 센다(서버의 길이 검사와 같다). 줄마다 최소 한 줄을 차지하고, 넘치는 글자는 perLine개마다 한 줄씩 늘린다.
 * (글자를 한 줄에 몰아 쓰는 경우가 가장 길다: 빈 줄 L-1개 + 남은 글자 전부)
 */
export function worstWrappedLines(maxChars: number, maxLines: number, perLine: number): number {
  let worst = 0;
  for (let lines = 1; lines <= maxLines; lines += 1) {
    const chars = maxChars - (lines - 1);
    if (chars < 0) break;
    worst = Math.max(worst, lines - 1 + Math.max(1, Math.ceil(chars / perLine)));
  }
  return worst;
}

// ---------- 글 보기 ----------

/** 글 보기의 내용 상자: 테두리 3 + 여백 12 (양쪽) */
const POST_BODY_CHROME = 2 * (BORDER + 12);
export const POST_BODY_TEXT_WIDTH = CONTENT_WIDTH - POST_BODY_CHROME;
/** 글 보기 제목 칸의 폭: 상자 안쪽 372 - 「◀ 목록」 버튼(60 + 그림자 3 + 간격 12) - 공지 표시(28 + 간격 8) */
export const POST_TITLE_TEXT_WIDTH = CONTENT_WIDTH - 4 - 6 - 24 - 75 - 36;
/** 글 보기 제목은 최대 두 줄로 접힌다. */
export const postTitleLines = (): number =>
  Math.ceil(TEAM_SPACE_LIMITS.postTitleMax / charsPerLine(POST_TITLE_TEXT_WIDTH));

/** 한 쪽에 보여 줄 댓글 수 */
export const COMMENTS_PAGE_SIZE = 3;

/** 글 보기가 처음에 보여 주는 내용 줄 수: 댓글 한 쪽과 함께 한 화면에 들어가는 가장 큰 값. 더 긴 글은 「크게 보기」로 펼친다. */
export const POST_BODY_FOLD_LINES = 11;
/** 접힌 내용 상자의 높이(px) */
export const POST_BODY_FOLD_HEIGHT = POST_BODY_CHROME + POST_BODY_FOLD_LINES * TEXT_LINE_HEIGHT;
/** 펼친 내용 상자의 가장 큰 높이(px): 줄 계산이 글꼴과 어긋나 한두 줄 넘친 글도 화면을 넘지 않고 상자 안에서 넘겨 본다. */
export const POST_BODY_FULL_HEIGHT = POST_BODY_CHROME + TEAM_SPACE_LIMITS.postBodyLinesMax * TEXT_LINE_HEIGHT;
/** 펼친 글의 가장 많은 줄 수: 글쓰기가 글 보기에서 접히는 줄로 세어 제한한다. */
export const postBodyWorstLines = (): number => TEAM_SPACE_LIMITS.postBodyLinesMax;

const listHeight = (rows: number, rowHeight: number = MEMBER_ROW): number =>
  rows * rowHeight + (rows + 1) * BORDER;

/** 글 보기 화면 전체 높이(내용 부분, 창 테두리 빼고): 제목 상자, 내용, 수정·삭제 줄, 댓글 한 쪽, 댓글 입력 */
export function postViewHeight(bodyLines: number, commentRows: number, withActions: boolean): number {
  const head = HEAD_CHROME + Math.max(postTitleLines() * BODY_LINE, 32) + GAP + SMALL_LINE;
  const body = POST_BODY_CHROME + bodyLines * TEXT_LINE_HEIGHT;
  const comments = LIST_HEAD + listHeight(commentRows) + 4 + SMALL_BUTTON_ROW;
  const sections = [head, body, ...(withActions ? [SMALL_BUTTON_ROW] : []), comments];
  return sections.reduce((sum, height) => sum + height, 0) + (sections.length - 1) * GAP;
}

/** 펼친 글 보기의 높이: 제목 상자, 내용 전체, 「작게 보기」·수정·삭제 줄. 댓글은 접혀 있다. */
export function postExpandedHeight(bodyLines: number): number {
  const head = HEAD_CHROME + Math.max(postTitleLines() * BODY_LINE, 32) + GAP + SMALL_LINE;
  return head + POST_BODY_CHROME + bodyLines * TEXT_LINE_HEIGHT + SMALL_BUTTON_ROW + 2 * GAP;
}

// ---------- 글쓰기 ----------

/** 글쓰기의 내용 입력칸: 제목 상자 안쪽 372 - 입력칸 테두리 6 - 여백 8×2 */
export const TEXTAREA_TEXT_WIDTH = CONTENT_WIDTH - 4 - 6 - 24 - 6 - 16;

/** 내용 입력칸의 줄 수: 글쓰기 화면에 들어가는 가장 큰 값. 더 긴 글은 입력칸 안에서 넘겨 본다. */
export const postTextareaRows = (): number => 15;

/** 입력칸 하나: 이름 줄 18 + 간격 4 + 입력칸 + 간격 4 + 글자 수 줄 18 */
const fieldHeight = (input: number): number => SMALL_LINE + 4 + input + 4 + SMALL_LINE;

/** 글쓰기 화면: 제목 상자(닫기 줄 + 제목 + 내용 + 공지 스위치 + 올리기) */
export function postFormHeight(textareaRows: number): number {
  const textarea = textareaRows * TEXT_LINE_HEIGHT + 16 + 6;
  const switchRow = BODY_LINE + 4 + SMALL_LINE;
  const form = [fieldHeight(44), fieldHeight(textarea), switchRow, SMALL_BUTTON_ROW + 1];
  const formHeight = form.reduce((sum, height) => sum + height, 0) + (form.length - 1) * GAP;
  return HEAD_CHROME + SMALL_BUTTON_ROW + GAP + formHeight;
}

// ---------- 게시판 목록 ----------

/** 게시판 목록 한 줄(결제내역 줄과 같은 32px, 줄 사이 1px 선) */
const TX_ROW = 32;
export function boardListHeight(rows: number): number {
  const list = rows * TX_ROW + (rows - 1) + 2 * BORDER;
  return LIST_HEAD + list + GAP + BUTTON_ROW;
}

// ---------- 일정 ----------

/** 한 쪽에 보여 줄 그날의 일정 수 */
export const DAY_ENTRIES_PAGE_SIZE = 3;
/** 달 이동 줄(24 + 그림자 자리 2) */
const MONTH_NAV = 26;
/** 달력: 위 테두리 + 요일 줄(20 + 선 3) + 주마다 한 칸 */
const calendarHeight = (weeks: number): number => BORDER + 20 + BORDER + weeks * CAL_DAY_HEIGHT_PX;

/** 일정 화면: 달 이동, 달력, 고른 날의 일정 한 쪽, 내 일정 추가 버튼 */
export function scheduleScreenHeight(weeks: number, entryRows: number): number {
  const sections = [MONTH_NAV, calendarHeight(weeks), LIST_HEAD + listHeight(entryRows), BUTTON_ROW];
  return sections.reduce((sum, height) => sum + height, 0) + (sections.length - 1) * GAP;
}

/** 일정 추가·수정 화면: 닫기 줄 + 내용 + 날짜 둘 + 종일 스위치 + 시간 둘 + 저장 */
export function scheduleFormHeight(): number {
  const switchRow = BODY_LINE + 4 + SMALL_LINE;
  const form = [fieldHeight(44), fieldHeight(44), switchRow, fieldHeight(44), SMALL_BUTTON_ROW + 1];
  const formHeight = form.reduce((sum, height) => sum + height, 0) + (form.length - 1) * GAP;
  return HEAD_CHROME + SMALL_BUTTON_ROW + GAP + formHeight;
}

// ---------- 한 줄 칸 ----------

/**
 * 댓글 줄에서 댓글 글이 쓸 수 있는 폭: 목록 안쪽 400 - 줄 여백 12×2 - 캐릭터 32 - 간격 12 - 삭제 자리(46 + 간격 12)
 * 댓글은 이 폭(작은 글꼴)에 다 들어가는 길이로 제한한다.
 */
export const COMMENT_TEXT_WIDTH = CONTENT_WIDTH - 2 * BORDER - 24 - 32 - 12 - 58;
