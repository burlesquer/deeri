import { OPERATOR_LIMITS } from '@deeri/shared';
import {
  charsPerLine,
  CONTENT_WIDTH,
  POST_BODY_TEXT_WIDTH,
  SMALL_GLYPH,
  TEXT_LINE_HEIGHT,
  worstWrappedLines,
} from '../team-space/team-space-layout';

/**
 * 공지 화면의 높이 예산. (순수 계산)
 * 패널 창은 800px을 넘지 못하고 공지 화면에는 스크롤이 생겨서는 안 되므로, 글자 수·줄 수 제한(OPERATOR_LIMITS)이 만드는
 * 가장 긴 공지가 보기와 쓰기 화면에 들어가는지 여기서 계산한다. 제한을 늘릴 때는 이 계산(notice-layout.test.ts)이 통과해야 한다.
 * 값은 team.css / team-space.css / support.css / controls.css / ui.css의 치수와 같아야 한다.
 */
const L = OPERATOR_LIMITS;

const GAP = 8;
/** 본문 글꼴 한 줄(line-height 1.5) */
const BODY_LINE = 22.5;
const SMALL_LINE = 18;
/** 작은 버튼 32 + 그림자 3 */
const SMALL_BUTTON_ROW = 35;
/** 운영 화면의 탭 줄(32 + 눌린 탭이 내려앉는 자리 3)과 그 아래 간격(16) */
const OPERATOR_TABS = 35 + 16;
/** 「내 정보」의 탭 줄(보통 버튼 44 + 아래 여백 4)과 그 아래 간격(16): 읽는 사람의 공지는 앱 정보 탭 안에 뜬다 */
const PROFILE_TABS = 48 + 16;
/** 취소·게시 줄(form-actions): 작은 버튼 32 + 아래 여백 4 */
const FORM_ACTIONS_ROW = 36;
/** 제목 상자(team-head): 테두리 6 + 여백 24 + 그림자 자리 4 */
const HEAD_CHROME = 34;
/** 내용 상자(space-post-body): 테두리 3 + 여백 12 (양쪽) */
const BODY_CHROME = 30;
/** 제목 칸의 폭: 제목 상자 안쪽 372 - 「◀ 목록」 버튼(60 + 그림자 3 + 간격 12) */
const TITLE_TEXT_WIDTH = CONTENT_WIDTH - 4 - 6 - 24 - 75;
/** 쓰기 화면 내용 입력칸의 글 폭: 본문 406 - 입력칸 테두리 6 - 여백 8×2. 글꼴은 작은 글꼴(support.css의 .support-small-area) */
const TEXTAREA_TEXT_WIDTH = CONTENT_WIDTH - 22;
const TEXTAREA_LINE = 18;
/** 쓰기 화면 아래 안내("게시하면 모든 사용자의 …")는 두 줄로 접힌다. */
const FORM_HINT_LINES = 2;

const sum = (sections: readonly number[], gap: number = GAP): number =>
  sections.reduce((total, height) => total + height, 0) + (sections.length - 1) * gap;

export const noticeTitleLines = (): number => Math.ceil(L.noticeTitleMax / charsPerLine(TITLE_TEXT_WIDTH));

/** 공지 보기에서 가장 길게 접히는 내용의 줄 수 */
export const noticeBodyWorstLines = (): number =>
  worstWrappedLines(L.noticeBodyMax, L.noticeBodyLinesMax, charsPerLine(POST_BODY_TEXT_WIDTH));

/** 내용 입력칸의 줄 수: 가장 길게 접히는 공지도 입력칸 안에서 스크롤 없이 보인다. */
export const noticeTextareaRows = (): number =>
  worstWrappedLines(L.noticeBodyMax, L.noticeBodyLinesMax, charsPerLine(TEXTAREA_TEXT_WIDTH, SMALL_GLYPH));

/**
 * 공지 보기 화면의 높이(내용 부분). 읽는 사람(내 정보 › 앱 정보 › 공지)은 탭 아래에 제목 상자와 내용뿐이고,
 * 운영자(운영 › 공지)는 탭 아래에 동작 줄(고치기·내리기)과 안내 두 줄이 더 붙는다.
 */
export function noticeViewHeight(viewer: 'reader' | 'operator'): number {
  const head = HEAD_CHROME + Math.max(noticeTitleLines() * BODY_LINE, 32) + GAP + SMALL_LINE;
  const body = BODY_CHROME + noticeBodyWorstLines() * TEXT_LINE_HEIGHT;
  if (viewer === 'reader') return PROFILE_TABS + sum([head, body]);
  return OPERATOR_TABS + sum([head, body, SMALL_BUTTON_ROW, SMALL_LINE, SMALL_LINE]);
}

/** 입력칸 하나: 이름 줄 18 + 간격 4 + 입력칸 + 간격 4 + 글자 수 줄 18 */
const fieldHeight = (input: number): number => SMALL_LINE + 4 + input + 4 + SMALL_LINE;

/** 공지 쓰기·고치기 화면의 높이(내용 부분): 탭, 제목 줄, 제목 칸, 내용 칸, 안내, 취소·게시 줄. 오류 상자는 빼고 센다. */
export function noticeFormHeight(): number {
  const textarea = noticeTextareaRows() * TEXTAREA_LINE + 16 + 6;
  const form = sum([fieldHeight(44), fieldHeight(textarea), FORM_HINT_LINES * SMALL_LINE, FORM_ACTIONS_ROW]);
  // 제목 줄(form-title-row): 본문 글꼴 한 줄 + 아래 여백 3
  return OPERATOR_TABS + sum([BODY_LINE + 3, form]);
}
