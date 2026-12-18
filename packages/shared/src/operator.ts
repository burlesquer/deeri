import { z } from 'zod';
import type { TeamMemberDto } from './api.js';

/**
 * 공지 · 의견 보내기 · 운영 화면 계약. 모든 요청은 Bearer이고, 팀이 없어도 쓸 수 있다.
 *
 * 운영자
 * - 앱 전체에 한 명뿐이고 서버 설정(OPERATOR_LOGIN_ID)으로만 정한다. 지정하거나 넘기거나 거두는 화면과 API는 없다.
 * - 팀 역할(관리자, 복후비·자산·주차 관리자)과 무관하다. UserDto.operator로 내려간다.
 * - /operator/* 는 운영자만 쓴다(아니면 FORBIDDEN). 여기 적힌 것만 내려가고, 결제 내역·캡처·카드번호·팀 글은 내려가지 않는다.
 *
 * 공지
 * - 제목(한 줄)과 내용이 있다. 목록에는 제목만 보이고, 열면 내용이 보인다.
 * - 기간이 없다. 쓰면 바로 '게시 중'이고, 내리면 '내림'이다.
 * - 안 읽음은 사람마다 따로다. 앱 정보 › 공지 목록에서 공지를 눌러 열면 POST /notices/:id/seen 으로 그 공지만 읽은 것이 된다.
 *   안 읽은 공지가 있으면 메뉴의 「내 정보」에 느낌표가 붙는다.
 *   (0.1.13 앱은 앱 정보 탭을 열 때 POST /notices/seen 으로 게시 중인 공지를 모두 읽은 것으로 한다. 그 길도 남겨 둔다.)
 * - 게시 중인 공지는 고쳐도 다시 안 읽음이 되지 않는다. 내린 공지는 고치거나 다시 게시할 수 없고 지울 수만 있다(다시 알리려면 새로 쓴다).
 *
 * 의견
 * - 의견은 보낸 계정에 묶여 서버에 저장된다(user_id). 그래서 어느 PC에서든 내 의견과 답글을 본다. 탈퇴하면 함께 지워진다.
 * - 운영 화면에는 누가 보냈는지 내려간다(sender): 닉네임, 이름, 팀, 그리고 운영체제. 로그인 아이디와 Slack 아이디, 계정 번호는 내려가지 않는다.
 * - 의견 하나는 글타래다: 보낸 사람(user)과 운영자(operator)의 글이 순서대로 쌓인다. 첫 글이 처음 보낸 내용이고, 한 타래에 feedbackMessagesMax개까지다.
 * - "어디까지 봤는지"는 양쪽 모두 서버에 글 번호로 적는다. 보낸 사람이 타래를 열면 그 답글들은 읽은 것이 되고, 운영자가 열면 그때까지의 글을 본 것이 된다.
 * - 타래를 지우면 어느 쪽이 지우든 타래 전체가 사라진다. 보낸 사람은 자기 타래만 읽고 쓰고 지운다(남의 것은 NOT_FOUND).
 * - 양쪽 모두 자기 글을 하나씩 지울 수도 있다(메시지의 deletable). 보낸 사람은 그 글 뒤에 운영자의 글이 없을 때만,
 *   운영자는 자기 글이면 언제든 지운다.
 *   보낸 사람의 글이 그것 하나뿐이었으면 타래도 함께 사라진다. 첫 글을 지우면 남은 글 가운데 첫 글이 목록에 보인다.
 *   글을 지워도 읽음 표시는 바뀌지 않는다. 상태와 deletable은 남은 글로 다시 정해진다
 *   (하나뿐인 답글을 지우면 보낸 사람에게는 답글이 없던 때로 돌아가고, 보낸 사람의 글은 다시 지울 수 있게 된다).
 *
 * 앱 버전 알림
 * - 앱은 요청마다 X-Deeri-Client: `<버전>; <windows|macos|other>` 를 붙인다. 서버는 사람과 OS마다 마지막으로 알린 버전을 적어 둔다
 *   (한 시간에 한 번, 그 OS의 버전이 바뀌면 곧바로). 한 사람이 Windows와 Mac을 함께 쓰면 둘 다 남는다.
 * - clientStaleDays일 동안 알리지 않은 기기는 현황에서 없는 것으로 친다. 알린 때는 어디에도 내려가지 않는다.
 *
 * 엔드포인트 -> 응답 data
 * GET  /notices                       -> NoticeListDto          (게시 중인 공지, 새것 먼저, noticesActiveMax개까지)
 * POST /notices/seen                  -> { ok: true }           (게시 중인 공지를 모두 읽은 것으로. 0.1.13 앱만 쓴다)
 * POST /notices/:id/seen              -> { ok: true }           (그 공지 하나를 읽은 것으로. 없거나 내린 공지면 NOT_FOUND)
 * GET  /support/overview              -> SupportOverviewDto     (메뉴의 느낌표: 안 읽은 공지 수, 새 답글이 달린 내 의견 수)
 * GET  /feedback?page=                -> MyFeedbackPageDto      (내 의견. 최근에 글이 달린 것 먼저)
 * POST /feedback                      -> MyFeedbackThreadDto    (이어 쓰기와 합쳐 한 사람이 시간당 feedbackPerHour, 하루 feedbackPerDay개. 넘으면 RATE_LIMITED)
 * GET  /feedback/:id                  -> MyFeedbackThreadDto    (타래를 연다: 답글을 읽은 것이 된다. 내 것이 아니면 NOT_FOUND)
 * POST /feedback/:id/messages         -> MyFeedbackThreadDto    (이어 쓰기. 글이 가득 찼으면 VALIDATION)
 * DELETE /feedback/:id                -> { ok: true }
 * DELETE /feedback/:id/messages/:messageId -> MyFeedbackMessageDeleteDto (내 글 하나를 지운다. 타래까지 사라졌으면 thread가 null.
 *                                        내 타래가 아니거나 없는 글이면 NOT_FOUND, 운영자의 글이거나 뒤에 답글이 달렸으면 VALIDATION)
 * GET  /operator/notices?page=        -> OperatorNoticePageDto  (범위를 벗어난 page는 마지막 쪽으로 맞춘다. 아래 목록들도 같다)
 * POST /operator/notices              -> OperatorNoticeDto
 * PUT  /operator/notices/:id          -> OperatorNoticeDto      (게시 중인 공지만. 없으면 NOT_FOUND, 내린 공지면 VALIDATION)
 * POST /operator/notices/:id/withdraw -> OperatorNoticeDto
 * DELETE /operator/notices/:id        -> { ok: true }           (내린 공지만. 게시 중이면 VALIDATION: 먼저 내려야 한다)
 * GET  /operator/feedback?page=       -> OperatorFeedbackPageDto
 * GET  /operator/feedback/:id         -> OperatorFeedbackThreadDto (타래를 연다: 열어 본 것이 된다. 없으면 NOT_FOUND)
 * POST /operator/feedback/:id/messages -> OperatorFeedbackThreadDto (답글을 덧붙인다)
 * DELETE /operator/feedback/:id       -> { ok: true }           (타래 전체를 지운다)
 * DELETE /operator/feedback/:id/messages/:messageId -> OperatorFeedbackMessageDeleteDto (운영자의 글 하나를 지운다.
 *                                        없는 타래나 글이면 NOT_FOUND, 보낸 사람의 글이면 VALIDATION)
 * GET  /operator/status               -> OperatorStatusDto
 * GET  /operator/teams?page=          -> OperatorTeamPageDto
 * GET  /operator/teams/:id/members?page= -> OperatorTeamMemberPageDto (팀원의 정보와 앱 버전. 없는 팀이면 NOT_FOUND)
 */

export const OPERATOR_LIMITS = {
  /** 공지 제목: 한 줄. 목록에는 제목만 보인다 */
  noticeTitleMax: 40,
  /** 가장 넓은 글자(한글)로 noticeBodyLinesMax줄을 꽉 채운 길이(한 줄 25자) */
  noticeBodyMax: 450,
  /**
   * 공지 내용의 줄 수: 공지 보기 화면에 보이는 줄(저절로 접힌 줄 포함). 스크롤 없이 들어가는 가장 큰 값이다.
   * 접힌 줄은 쓰기 화면이 지키고 서버는 줄바꿈으로만 검사한다. 늘릴 때는 데스크톱의 notice-layout.test.ts가 통과하는지 본다
   */
  noticeBodyLinesMax: 18,
  /** 사용자에게 한 번에 내려 주는 게시 중인 공지 수 */
  noticesActiveMax: 10,
  /** 운영 화면 공지 목록 한 쪽 */
  noticesPageSize: 4,
  feedbackBodyMax: 500,
  /**
   * 의견과 답변의 줄 수(줄바꿈 기준). 의견 보내기의 입력칸(FeedbackForm.tsx의 ROWS, 19줄)에 줄이 접히지 않으면 한눈에 들어오는 값이다.
   * 줄이 접혀 그보다 길어진 글은 입력칸과 글타래 안에서 넘겨 본다
   */
  feedbackBodyLinesMax: 18,
  /** 한 타래에 쌓을 수 있는 글 수(보낸 사람과 운영자의 글을 합쳐서) */
  feedbackMessagesMax: 20,
  /** 내 의견 목록 한 쪽(게시판 목록과 같은 줄 수) */
  myFeedbackPageSize: 8,
  /** 한 사람이 보낼 수 있는 의견 수 */
  feedbackPerHour: 5,
  feedbackPerDay: 20,
  /** 운영 화면 의견함 한 쪽 */
  feedbackPageSize: 4,
  /** 운영 화면 팀별 인원 한 쪽 */
  teamsPageSize: 4,
  /** 운영 화면 팀원별 버전 한 쪽 */
  teamMembersPageSize: 6,
  /** 이만큼(일) 알리지 않은 기기는 현황에서 뺀다: 쓰지 않는 옛 PC 때문에 계속 옛 버전으로 보이지 않게 한다 */
  clientStaleDays: 30,
} as const;

const L = OPERATOR_LIMITS;

const lineCount = (text: string): number => text.split('\n').length;
/** 줄 끝의 \r 과 앞뒤 공백을 정리한다. 줄 수 제한은 정리한 뒤의 줄바꿈으로 센다. */
const normalizeText = (text: string): string => text.replace(/\r\n?/g, '\n').trim();

const limitedText = (max: number, lines: number, name: string) =>
  z
    .string()
    .transform(normalizeText)
    .pipe(
      z
        .string()
        .min(1, `${name}을 입력해 주세요.`)
        .max(max, `${name}은 ${max}자 이하여야 합니다.`)
        .refine((text) => lineCount(text) <= lines, `${name}은 ${lines}줄 이하여야 합니다.`),
    );

/** 공지 한 건: 제목(한 줄)과 내용. 게시판 글과 같다. */
export const noticeSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, '제목을 입력해 주세요.')
    .max(L.noticeTitleMax, `제목은 ${L.noticeTitleMax}자 이하여야 합니다.`)
    .refine((title) => !/[\r\n]/.test(title), '제목에는 줄바꿈을 쓸 수 없습니다.'),
  body: limitedText(L.noticeBodyMax, L.noticeBodyLinesMax, '내용'),
});
export type NoticeRequest = z.infer<typeof noticeSchema>;

export const CLIENT_OS = ['windows', 'macos', 'other'] as const;
export const clientOsSchema = z.enum(CLIENT_OS);
export type ClientOs = z.infer<typeof clientOsSchema>;

export const feedbackBodySchema = limitedText(L.feedbackBodyMax, L.feedbackBodyLinesMax, '내용');

/** 새 의견: 내용과 보내는 PC의 운영체제 */
export const feedbackCreateSchema = z.object({ body: feedbackBodySchema, os: clientOsSchema });
export type FeedbackCreateRequest = z.infer<typeof feedbackCreateSchema>;

/** 이어 쓰기와 운영자의 답글 */
export const feedbackMessageSchema = z.object({ body: feedbackBodySchema });
export type FeedbackMessageRequest = z.infer<typeof feedbackMessageSchema>;

export const operatorPageQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1) });

// ---------- 앱 버전 알림 ----------

export const CLIENT_HEADER = 'x-deeri-client';

/** 1.2.3 또는 1.2.3-beta.1 */
const VERSION_PATTERN = /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})(?:-([0-9A-Za-z.]{1,16}))?$/;
const CLIENT_HEADER_PATTERN = /^([^;\s]{1,40}); (windows|macos|other)$/;

export interface ClientReport {
  version: string;
  os: ClientOs;
}

/** Node의 process.platform을 서버에 알리는 OS 이름으로 */
export function clientOsOf(platform: string): ClientOs {
  if (platform === 'win32') return 'windows';
  return platform === 'darwin' ? 'macos' : 'other';
}

/** 앱이 붙이는 헤더 값. 버전이 형식에 맞지 않으면(개발 빌드 등) null: 헤더를 붙이지 않는다. */
export function formatClientHeader(version: string, os: ClientOs): string | null {
  return VERSION_PATTERN.test(version) ? `${version}; ${os}` : null;
}

/** 헤더 값을 읽는다. 형식이 조금이라도 다르면 null: 서버는 없는 것으로 친다. */
export function parseClientHeader(value: unknown): ClientReport | null {
  if (typeof value !== 'string') return null;
  const match = CLIENT_HEADER_PATTERN.exec(value);
  const version = match?.[1];
  const os = clientOsSchema.safeParse(match?.[2]);
  if (!version || !os.success || !VERSION_PATTERN.test(version)) return null;
  return { version, os: os.data };
}

/** 버전 비교(semver): a가 높으면 양수. 숫자 셋을 차례로 보고, 같으면 정식판이 시험판(-beta 등)보다 높다. */
export function compareVersions(a: string, b: string): number {
  const left = VERSION_PATTERN.exec(a);
  const right = VERSION_PATTERN.exec(b);
  if (!left || !right) return left ? 1 : right ? -1 : 0;
  for (const index of [1, 2, 3]) {
    const diff = Number(left[index]) - Number(right[index]);
    if (diff !== 0) return diff;
  }
  const [leftTag, rightTag] = [left[4], right[4]];
  if (leftTag === rightTag) return 0;
  if (leftTag === undefined) return 1;
  if (rightTag === undefined) return -1;
  return leftTag < rightTag ? -1 : 1;
}

// ---------- 응답 ----------

export interface NoticeDto {
  id: string;
  /** 목록에는 제목만 보인다 */
  title: string;
  body: string;
  /** 게시한 때(ISO): 처음 쓴 때, 고쳤으면 마지막으로 고친 때. 목록도 이 순서다 */
  publishedAt: string;
  /** 내가 아직 읽지 않았다(열어 보지 않았다) */
  unread: boolean;
}

export interface NoticeListDto {
  /** 게시 중인 공지. 새것 먼저 */
  items: NoticeDto[];
  unreadCount: number;
}

/** 게시 중 / 내림 */
export type NoticeStatus = 'active' | 'withdrawn';

export interface OperatorNoticeDto {
  id: string;
  title: string;
  body: string;
  status: NoticeStatus;
  createdAt: string;
  updatedAt: string;
  /** 내린 때. 내리지 않았으면 null */
  withdrawnAt: string | null;
}

interface PageDto<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

/** 운영 화면 공지 목록 한 쪽. 새로 쓴 것 먼저 */
export type OperatorNoticePageDto = PageDto<OperatorNoticeDto>;

export type FeedbackAuthor = 'user' | 'operator';

export interface FeedbackMessageDto {
  /** 글 번호. 뒤에 쓴 글일수록 크다(서버 전체에서 늘어난다) */
  id: number;
  author: FeedbackAuthor;
  body: string;
  createdAt: string;
}

/** 메뉴의 「내 정보」 느낌표에 쓰는 요약 */
export interface SupportOverviewDto {
  unreadNotices: number;
  /** 새 답글이 달린 내 의견 수 */
  unreadReplies: number;
}

/**
 * 보낸 사람이 보는 자기 의견의 상태.
 * received: 접수(운영자가 아직 열지 않았다) / seen: 확인함 / replied: 답글 / new-reply: 새 답글(아직 읽지 않은 운영자의 글이 있다)
 */
export type MyFeedbackStatus = 'received' | 'seen' | 'replied' | 'new-reply';

export interface MyFeedbackSummaryDto {
  id: string;
  /** 첫 글 */
  preview: string;
  os: ClientOs;
  createdAt: string;
  status: MyFeedbackStatus;
  messageCount: number;
}

/** 내 의견 한 쪽. unreadCount는 전체에서 새 답글이 달린 의견 수 */
export interface MyFeedbackPageDto extends PageDto<MyFeedbackSummaryDto> {
  unreadCount: number;
}

export interface MyFeedbackMessageDto extends FeedbackMessageDto {
  /** 운영자의 글이고, 이번에 열기 전까지 읽지 않았다 */
  unread: boolean;
  /** 내가 쓴 글이고 그 뒤에 운영자의 글이 없다: 지울 수 있다 */
  deletable: boolean;
}

export interface MyFeedbackThreadDto {
  id: string;
  os: ClientOs;
  createdAt: string;
  /** 이번에 열기 전의 상태 */
  status: MyFeedbackStatus;
  /** 쓴 순서대로 */
  messages: MyFeedbackMessageDto[];
}

/** 내 글 하나를 지운 결과. 남은 글이 없어 타래까지 사라졌으면 thread가 null이다. */
export interface MyFeedbackMessageDeleteDto {
  thread: MyFeedbackThreadDto | null;
}

/**
 * 운영자가 보는 타래의 상태.
 * new: 한 번도 열지 않았다(새 의견) / updated: 마지막으로 연 뒤에 보낸 사람이 글을 덧붙였다(새 글)
 * replied: 마지막 글이 운영자의 답글이다(답글함) / seen: 열어 봤고 답글을 기다리는 글이 있다(확인함)
 */
export type OperatorFeedbackStatus = 'new' | 'updated' | 'replied' | 'seen';

/** 의견을 보낸 사람. 닉네임과 이름, 팀뿐이다: 로그인 아이디와 Slack 아이디, 계정 번호는 넣지 않는다. */
export interface FeedbackSenderDto {
  nickname: string;
  /** 이름(실명). 아직 입력하지 않았으면 null */
  name: string | null;
  /** 지금 속한 팀. 팀이 없으면 null */
  team: { department: string; name: string } | null;
}

/** 의견함 한 줄 */
export interface OperatorFeedbackSummaryDto {
  id: string;
  sender: FeedbackSenderDto;
  /** 첫 글 */
  preview: string;
  os: ClientOs;
  createdAt: string;
  status: OperatorFeedbackStatus;
  messageCount: number;
}

/** 의견함 한 쪽. 새로 받은 것 먼저. newCount는 전체에서 새 의견이거나 새 글이 달린 타래 수 */
export interface OperatorFeedbackPageDto extends PageDto<OperatorFeedbackSummaryDto> {
  newCount: number;
}

export interface OperatorFeedbackMessageDto extends FeedbackMessageDto {
  /** 운영자가 쓴 글이다: 언제든 지울 수 있다 */
  deletable: boolean;
}

export interface OperatorFeedbackThreadDto {
  id: string;
  sender: FeedbackSenderDto;
  os: ClientOs;
  createdAt: string;
  status: OperatorFeedbackStatus;
  messages: OperatorFeedbackMessageDto[];
}

/** 운영자의 글 하나를 지운 결과. 첫 글은 보낸 사람의 것이라 타래는 남는다. */
export interface OperatorFeedbackMessageDeleteDto {
  thread: OperatorFeedbackThreadDto;
}

export interface OperatorStatusDto {
  teamCount: number;
  userCount: number;
  /** 요즘(clientStaleDays일 안에) 알린 기기의 버전 가운데 가장 높은 것. 그런 기기가 없으면 null */
  latestVersion: string | null;
  /** 요즘 알린 기기가 하나라도 있고, 그 기기들이 모두 최신 버전인 사람 수 */
  latestVersionUsers: number;
}

export interface OperatorTeamDto {
  id: string;
  department: string;
  name: string;
  adminNickname: string;
  memberCount: number;
}

/** 팀별 인원 한 쪽. 인원이 많은 팀 먼저 */
export type OperatorTeamPageDto = PageDto<OperatorTeamDto>;

/** 팀원이 쓰는 앱 하나(OS마다 하나) */
export interface OperatorClientDto {
  os: ClientOs;
  version: string;
  /** 최신 버전(OperatorStatusDto.latestVersion)보다 낮다 */
  outdated: boolean;
}

/**
 * 팀원 한 사람: 팀 화면의 팀원 정보(닉네임, 이름, Slack ID, 역할, 캐릭터, 가입한 때)와 쓰는 앱들.
 * 계정 번호와 로그인 아이디, 마지막으로 쓴 때는 내려가지 않는다.
 */
export interface OperatorTeamMemberDto extends Omit<TeamMemberDto, 'id'> {
  /** 요즘 알린 기기들. windows, macos, other 순서. 비어 있으면 모름 */
  clients: OperatorClientDto[];
  /** 옛 버전인 기기가 하나라도 있다 */
  outdated: boolean;
}

/** 팀원 한 쪽. 관리자 먼저, 그다음 가입 순 */
export interface OperatorTeamMemberPageDto extends PageDto<OperatorTeamMemberDto> {
  team: { department: string; name: string };
}
