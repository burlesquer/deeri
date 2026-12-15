import {
  OPERATOR_LIMITS,
  type ClientOs,
  type FeedbackSenderDto,
  type MyFeedbackStatus,
  type NoticeStatus,
  type OperatorClientDto,
  type OperatorFeedbackStatus,
} from '@deeri/shared';
import { teamLabel } from '../../../../common/team-info';
import { CONTENT_MAX_HEIGHT, ERROR_NOTICE_ALLOWANCE } from '../team-space/team-space-layout';

/** 공지·의견·운영 화면에 보여 줄 글귀와 날짜, 글타래의 높이와 스크롤 위치. (순수 계산) 날짜는 모두 한국 시간(KST)이다. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** ISO 시각이나 'YYYY-MM-DD'를 한국 날짜 'YYYY-MM-DD'로. 해석할 수 없으면 null */
function kstDate(value: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 2026.12.14 */
export function dotDate(value: string): string {
  const date = kstDate(value);
  return date ? date.replaceAll('-', '.') : '-';
}

/** 목록의 날짜: 12.14 */
export const shortDate = (value: string): string => dotDate(value).slice(5);

/** 의견함 목록 줄에 쓰는 보낸 사람의 짧은 이름: 이름이 있으면 이름, 없으면 닉네임 */
export function senderShortName(sender: Pick<FeedbackSenderDto, 'nickname' | 'name'>): string {
  return sender.name?.trim() || sender.nickname;
}

/** 타래 첫 글 옆에 붙는 말: 팀이 있으면 `팀 · 운영체제`, 없으면 운영체제만 */
export function senderNote(sender: Pick<FeedbackSenderDto, 'team'>, os: ClientOs): string {
  return sender.team ? `${teamLabel(sender.team)} · ${OS_LABELS[os]}` : OS_LABELS[os];
}

/** 앱 정보 › 공지 목록 한 쪽의 줄 수(지난 업데이트 목록과 같다) */
export const NOTICE_LIST_PAGE_SIZE = 4;

export interface EntryMeta {
  text: string;
  /** 새것이 있다: 노란 꼬리표로 그린다 */
  fresh: boolean;
}

/** 앱 정보의 「공지」 줄 오른쪽: 안 읽은 것이 있으면 `새 공지 N개`, 없으면 `N개`, 게시 중인 공지가 없으면 `없음` */
export function noticeEntryMeta(total: number, unread: number): EntryMeta {
  if (unread > 0) return { text: `새 공지 ${unread}개`, fresh: true };
  return { text: total > 0 ? `${total}개` : '없음', fresh: false };
}

/** 앱 정보의 「의견」 줄 오른쪽: 새 답글이 달린 의견이 있을 때만 `새 답글 N개` */
export const feedbackEntryMeta = (unreadReplies: number): EntryMeta | null =>
  unreadReplies > 0 ? { text: `새 답글 ${unreadReplies}개`, fresh: true } : null;

/** 팀원 줄의 앱 버전: `Windows 0.1.13 · macOS 0.1.12`. 알린 기기가 없으면 모름 */
export function clientsText(clients: readonly Pick<OperatorClientDto, 'os' | 'version'>[]): string {
  return clients.length === 0 ? UNKNOWN_CLIENT : clients.map((client) => `${OS_LABELS[client.os]} ${client.version}`).join(' · ');
}

export const UNKNOWN_CLIENT = '모름';

export const OS_LABELS: Readonly<Record<ClientOs, string>> = { windows: 'Windows', macos: 'macOS', other: '기타' };

/** 상태 표시의 모양: accent는 노랑(새것), ink는 검정 바탕, line은 테두리만 */
export type TagTone = 'accent' | 'ink' | 'line';
export interface TagSpec {
  label: string;
  tone: TagTone;
}

export const MY_FEEDBACK_TAGS: Readonly<Record<MyFeedbackStatus, TagSpec>> = {
  received: { label: '접수', tone: 'line' },
  seen: { label: '확인함', tone: 'line' },
  replied: { label: '답글', tone: 'ink' },
  'new-reply': { label: '새 답글', tone: 'accent' },
};

export const OPERATOR_FEEDBACK_TAGS: Readonly<Record<OperatorFeedbackStatus, TagSpec>> = {
  new: { label: '새 의견', tone: 'accent' },
  updated: { label: '새 글', tone: 'accent' },
  replied: { label: '답글함', tone: 'ink' },
  seen: { label: '확인함', tone: 'line' },
};

export const NOTICE_TAGS: Readonly<Record<NoticeStatus, TagSpec>> = {
  active: { label: '게시 중', tone: 'ink' },
  withdrawn: { label: '내림', tone: 'line' },
};

/** 공지 보기의 한 줄 설명: 지금 사용자에게 어떻게 보이는지 */
export const NOTICE_STATE_HINTS: Readonly<Record<NoticeStatus, string>> = {
  active: '사용자에게 보이고 있습니다. 내리면 바로 사라집니다.',
  withdrawn: '내린 공지라 사용자에게 보이지 않습니다. 삭제만 할 수 있습니다.',
};

/** 내린 공지만 지울 수 있고, 내린 공지는 지우는 것밖에 할 수 없다(서버도 같은 규칙으로 막는다). */
export const canDeleteNotice = (status: NoticeStatus): boolean => status === 'withdrawn';

/** 입력칸 아래의 글자 수 (예: 23 / 500자) */
export const counterText = (value: string, max: number): string => `${value.length} / ${max}자`;

/** 여러 줄 입력칸: 줄바꿈을 \n으로, 탭을 빈칸으로 바꾸고, 줄 수와 글자 수 제한을 넘는 부분은 받지 않는다. */
export function cleanText(text: string, max: number, lines: number): string {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  return normalized.split('\n').slice(0, lines).join('\n').slice(0, max);
}

export const cleanFeedbackText = (text: string): string =>
  cleanText(text, OPERATOR_LIMITS.feedbackBodyMax, OPERATOR_LIMITS.feedbackBodyLinesMax);

// ---------- 글타래 ----------

/**
 * 글 머리 줄의 시각: 12.14 10:12 (한국 시간, 24시간제). 올해 쓴 글이 아니면 해를 붙인다(2025.12.31 23:59).
 * 시각이 없는 날짜('YYYY-MM-DD')나 해석할 수 없는 값은 날짜 표기(dotDate)를 그대로 따른다.
 */
export function talkStamp(value: string, now: number = Date.now()): string {
  const time = Date.parse(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(time)) return dotDate(value);
  const stamp = new Date(time + KST_OFFSET_MS).toISOString();
  const thisYear = new Date(now + KST_OFFSET_MS).toISOString().slice(0, 4);
  const date = stamp.slice(0, 10).replaceAll('-', '.');
  return `${stamp.startsWith(thisYear) ? date.slice(5) : date} ${stamp.slice(11, 16)}`;
}

/** 이어 쓰는 입력칸에 한 번에 보이는 줄 수. 더 긴 글(feedbackBodyLinesMax줄까지)은 입력칸 안에서 넘겨 본다. */
export const TALK_COMPOSER_ROWS = 4;
const TALK_LINE_HEIGHT = 18;
const TALK_GAP = 8;
/** 글타래 위의 탭 줄 가운데 높은 쪽: 「내 정보」의 탭 줄(48)과 그 아래 간격(16). 운영 화면의 탭 줄은 51이다 */
const TALK_TABS = 64;
/** 제목 줄(「◀ 목록」 작은 버튼 32 + 아래 여백 3) */
const TALK_TITLE_ROW = 35;
/** 입력칸 묶음: 입력칸(줄 높이 × 줄 수 + 여백 16 + 테두리 6) + 간격 8 + 글자 수·보내기 줄(작은 버튼 32 + 아래 여백 4) */
const TALK_COMPOSER_HEIGHT = TALK_COMPOSER_ROWS * TALK_LINE_HEIGHT + 22 + TALK_GAP + 36;
/**
 * 글타래가 차지할 수 있는 가장 큰 높이(px): 패널(최대 800px)의 본문에서 탭, 제목 줄, 입력칸 묶음, 오류 상자 자리를 뺀 나머지.
 * 주고받은 글이 이보다 길면 화면이 아니라 글타래 안에서만 넘겨 본다(대화라서 쪽으로 나누지 않는다).
 * 값은 support.css / ui.css / profile.css의 치수와 같아야 한다.
 */
export const TALK_VIEW_MAX_HEIGHT =
  CONTENT_MAX_HEIGHT - TALK_TABS - TALK_TITLE_ROW - 2 * TALK_GAP - TALK_COMPOSER_HEIGHT - ERROR_NOTICE_ALLOWANCE;

export interface TalkScrollEdges {
  /** 위쪽에 가려진 글이 있다 */
  above: boolean;
  /** 아래쪽에 가려진 글이 있다(위로 올려 보는 중이다) */
  below: boolean;
}

/** 스크롤 위치의 소수점 오차는 가려진 것으로 치지 않는다. */
const SCROLL_EPSILON = 1;

/**
 * 글타래의 위아래 어느 쪽에 가려진 글이 있는지. 글타래는 아래에서부터 쌓는 상자(column-reverse)라
 * scrollTop이 맨 아래에서 0이고 위로 올릴수록 음수로 커진다.
 */
export function talkScrollEdges(box: Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>): TalkScrollEdges {
  const fromBottom = Math.abs(box.scrollTop);
  const hidden = box.scrollHeight - box.clientHeight;
  return { above: hidden - fromBottom > SCROLL_EPSILON, below: fromBottom > SCROLL_EPSILON };
}
