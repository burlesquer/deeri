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
import { charsPerLine, CONTENT_WIDTH, SMALL_GLYPH } from '../team-space/team-space-layout';

/** 공지·의견·운영 화면에 보여 줄 글귀와 날짜, 글타래의 쪽 나누기. (순수 계산) 날짜는 모두 한국 시간(KST)이다. */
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

// ---------- 글타래의 쪽 나누기 ----------

/** 말풍선 한 개의 글 폭: 본문 406 - 들여쓰기 36 - 테두리 6 - 여백 24 (support.css의 .talk-message) */
const TALK_TEXT_WIDTH = CONTENT_WIDTH - 36 - 6 - 24;
/** 작은 글꼴 한 줄(18px)에 들어가는 글자 수 */
const TALK_CHARS_PER_LINE = charsPerLine(TALK_TEXT_WIDTH, SMALL_GLYPH);
const TALK_LINE_HEIGHT = 18;
/** 말풍선의 글 밖 높이: 테두리 6 + 여백 16 + 머리 줄 18 + 간격 4 + 말풍선 사이 간격 8 */
const TALK_MESSAGE_CHROME = 52;
/**
 * 한 쪽에 쌓을 말풍선 높이의 합(px). 패널(최대 800px)에서 탭, 제목 줄, 삭제 줄(운영 화면), 입력칸(여섯 줄), 보내기 줄을 뺀 자리다.
 * 글 하나가 이보다 길면 그 글 혼자 한 쪽을 쓴다: 아주 긴 글이면 그 쪽은 화면을 넘겨 봐야 할 수 있다.
 */
export const TALK_PAGE_BUDGET = 276;

/** 글 하나가 차지할 높이의 어림(가장 넓은 글자 기준이라 실제보다 작지 않다). */
export function talkMessageHeight(body: string): number {
  const rows = body.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / TALK_CHARS_PER_LINE)), 0);
  return TALK_MESSAGE_CHROME + rows * TALK_LINE_HEIGHT;
}

/** 글을 쓴 순서대로 쪽에 나눠 담는다. 한 쪽의 높이 합이 budget을 넘지 않게 하되, 쪽마다 글이 하나는 들어간다. */
export function talkPages<T extends { body: string }>(messages: readonly T[], budget: number = TALK_PAGE_BUDGET): T[][] {
  const pages: T[][] = [];
  let current: T[] = [];
  let used = 0;
  for (const message of messages) {
    const height = talkMessageHeight(message.body);
    if (current.length > 0 && used + height > budget) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current = [...current, message];
    used += height;
  }
  return current.length > 0 ? [...pages, current] : pages;
}
