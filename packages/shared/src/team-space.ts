import { z } from 'zod';
import type { Character } from './character.js';

/**
 * 팀 게시판 · 팀 일정 계약. 팀이 있어야 쓸 수 있다(없으면 NOT_IN_TEAM). 모든 요청은 Bearer.
 * 펫 메뉴의 「팀」 하위 메뉴(팀원 / 게시판 / 일정)에서 열린다.
 *
 * 게시판
 * - 그냥 글이다: 제목과 내용. 누구나 쓰고, 누구나 「공지」로 올릴 수 있다. 공지는 목록 맨 위(공지끼리는 최신순), 나머지는 최신순.
 * - 고치기와 지우기는 글쓴이만(팀 관리자도 남의 글은 지울 수 없다).
 * - 댓글: 한 줄. 지우기는 댓글 쓴 사람만. 고치기는 없다.
 * - 화면에 스크롤이 생기지 않도록 글자 수와 줄 수를 제한한다(TEAM_SPACE_LIMITS). 목록과 댓글은 쪽 단위로 본다.
 * - 안 읽음(느낌표):
 *     unread      = 남이 쓴 글이고, 내가 팀에 들어온 뒤에 올라왔고, 아직 열어 보지 않았다.
 *     newComments = 내가 쓴 글이고, 내가 마지막으로 연 뒤에 남이 댓글을 달았다.
 *   글을 열면(GET /board/posts/:id) 그 글은 읽은 것이 된다. 글을 고쳐도 다시 안 읽음이 되지 않는다.
 *
 * 일정
 * - 팀원마다 자기 일정을 적고 팀 전체가 본다. 고치기·지우기는 자기 일정만.
 * - 하루 또는 여러 날(startDate ~ endDate, 끝 날 포함). 종일이 아니면 시작·종료 시간을 적는다.
 * - 새 일정(느낌표) = 남이 올렸고, 내가 일정 화면을 마지막으로 본(seenAt) 뒤에 만들어졌다.
 *   화면은 열 때 받은 seenAt을 기준으로 새 일정을 표시하고, 곧바로 POST /schedule/seen 으로 "봤다"고 알린다.
 *   그래서 느낌표는 그 화면에서는 남아 있다가 다음에 열 때 사라진다. 한 번도 본 적이 없으면 팀에 들어온 때가 기준이다.
 * - 팀을 나가면 그 사람의 일정은 지운다. 글과 댓글은 남는다.
 *
 * 엔드포인트 -> 응답 data
 * GET    /team-space/overview              -> TeamSpaceOverviewDto   (메뉴의 느낌표)
 * GET    /board/posts?page=                -> BoardPageDto           (범위를 벗어난 page는 마지막 쪽으로 맞춘다)
 * GET    /board/posts/:id                  -> BoardPostDto           (읽음 처리. 없거나 다른 팀 글이면 BOARD_POST_NOT_FOUND 404)
 * POST   /board/posts                      -> BoardPostDto
 * PUT    /board/posts/:id                  -> BoardPostDto           (글쓴이만, 아니면 FORBIDDEN)
 * DELETE /board/posts/:id                  -> { ok: true }           (글쓴이만)
 * POST   /board/posts/:id/comments         -> BoardPostDto           (댓글이 commentsPerPostMax면 VALIDATION)
 * DELETE /board/posts/:id/comments/:commentId -> BoardPostDto        (없으면 BOARD_COMMENT_NOT_FOUND 404)
 * GET    /schedule?month=YYYY-MM           -> ScheduleMonthDto       (그 달과 하루라도 겹치는 일정)
 * POST   /schedule                         -> ScheduleEntryDto
 * PUT    /schedule/:id                     -> ScheduleEntryDto       (내 일정만. 없거나 남의 것이면 SCHEDULE_NOT_FOUND 404)
 * DELETE /schedule/:id                     -> { ok: true }
 * POST   /schedule/seen                    -> { ok: true }
 */

export const TEAM_SPACE_LIMITS = {
  postTitleMax: 30,
  /**
   * 글 내용: 글자 수와 줄 수를 함께 제한해, 글 보기 화면이 스크롤 없이 한 화면에 들어온다.
   * 줄 수는 글 보기에 보이는 줄(저절로 접힌 줄 포함)이다. 접힌 줄은 글꼴이 있는 앱만 셀 수 있어 입력칸이 지키고, 서버는 줄바꿈으로만 검사한다.
   * 글 보기는 앞의 몇 줄만 보여 주고 「크게 보기」로 펼친다: 펼치면 댓글이 접히고 이 줄 수까지 한 화면에 들어온다(데스크톱의 team-space-layout.ts)
   */
  postBodyMax: 500,
  postBodyLinesMax: 21,
  /** 댓글은 한 줄이다(줄바꿈 없음). 댓글 줄의 한 줄 칸(삭제 버튼이 있을 때)에 다 들어가는 길이다 */
  commentMax: 22,
  commentsPerPostMax: 100,
  /** 게시판 목록 한 쪽의 글 수 */
  postsPageSize: 8,
  scheduleTitleMax: 20,
  /** 일정 하나가 걸칠 수 있는 날 수(끝 날 포함) */
  scheduleSpanDaysMax: 31,
  /** 한 사람이 한 달에 시작하는 일정 수 */
  schedulesPerMonthMax: 40,
} as const;

const L = TEAM_SPACE_LIMITS;

const lineCount = (text: string): number => text.split('\n').length;

/** 줄 끝 공백과 \r 을 정리한다. 줄 수 제한은 정리한 뒤의 줄바꿈으로 센다. */
const normalizeBody = (text: string): string => text.replace(/\r\n?/g, '\n').trim();

export const boardPostSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, '제목을 입력해 주세요.')
    .max(L.postTitleMax, `제목은 ${L.postTitleMax}자 이하여야 합니다.`)
    .refine((title) => !/[\r\n]/.test(title), '제목에는 줄바꿈을 쓸 수 없습니다.'),
  body: z
    .string()
    .transform(normalizeBody)
    .pipe(
      z
        .string()
        .min(1, '내용을 입력해 주세요.')
        .max(L.postBodyMax, `내용은 ${L.postBodyMax}자 이하여야 합니다.`)
        .refine((body) => lineCount(body) <= L.postBodyLinesMax, `내용은 ${L.postBodyLinesMax}줄 이하여야 합니다.`),
    ),
  notice: z.boolean().default(false),
});
export type BoardPostRequest = z.infer<typeof boardPostSchema>;

export const boardCommentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, '댓글을 입력해 주세요.')
    .max(L.commentMax, `댓글은 ${L.commentMax}자 이하여야 합니다.`)
    .refine((body) => !/[\r\n]/.test(body), '댓글에는 줄바꿈을 쓸 수 없습니다.'),
});
export type BoardCommentRequest = z.infer<typeof boardCommentSchema>;

export const boardPageQuerySchema = z.object({ page: z.coerce.number().int().min(1).default(1) });
export type BoardPageQuery = z.infer<typeof boardPageQuerySchema>;

const isRealDate = (value: string): boolean => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** YYYY-MM-DD (실제로 있는 날) */
export const scheduleDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '날짜를 다시 확인해 주세요.')
  .refine(isRealDate, '날짜를 다시 확인해 주세요.');

/** HH:MM (24시간) */
export const scheduleTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, '시간은 14:00처럼 적어 주세요.');

export const scheduleMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, '달을 다시 확인해 주세요.');
export const scheduleMonthQuerySchema = z.object({ month: scheduleMonthSchema });

const DAY_MS = 24 * 60 * 60 * 1000;

/** 두 날짜 사이의 날 수(끝 날 포함). 같은 날이면 1. */
export const scheduleSpanDays = (startDate: string, endDate: string): number =>
  Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / DAY_MS) + 1;

/**
 * 일정 한 건. endDate를 비우면 하루짜리다(서버는 startDate와 같게 저장한다).
 * allDay가 꺼져 있으면 startTime·endTime이 필수이고, 하루짜리일 때는 endTime이 startTime보다 늦어야 한다.
 * allDay가 켜져 있으면 시간은 서버가 null로 저장한다.
 */
export const scheduleEntrySchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, '내용을 입력해 주세요.')
      .max(L.scheduleTitleMax, `내용은 ${L.scheduleTitleMax}자 이하여야 합니다.`)
      .refine((title) => !/[\r\n]/.test(title), '내용에는 줄바꿈을 쓸 수 없습니다.'),
    startDate: scheduleDateSchema,
    endDate: scheduleDateSchema.nullable().default(null),
    allDay: z.boolean().default(true),
    startTime: scheduleTimeSchema.nullable().default(null),
    endTime: scheduleTimeSchema.nullable().default(null),
  })
  .superRefine((entry, ctx) => {
    const endDate = entry.endDate ?? entry.startDate;
    if (endDate < entry.startDate) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: '종료일은 시작일보다 빠를 수 없습니다.' });
      return;
    }
    if (scheduleSpanDays(entry.startDate, endDate) > L.scheduleSpanDaysMax) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: `일정은 ${L.scheduleSpanDaysMax}일까지 적을 수 있습니다.` });
    }
    if (entry.allDay) return;
    if (!entry.startTime) ctx.addIssue({ code: 'custom', path: ['startTime'], message: '시작 시간을 입력해 주세요.' });
    if (!entry.endTime) ctx.addIssue({ code: 'custom', path: ['endTime'], message: '종료 시간을 입력해 주세요.' });
    if (entry.startTime && entry.endTime && endDate === entry.startDate && entry.endTime <= entry.startTime) {
      ctx.addIssue({ code: 'custom', path: ['endTime'], message: '종료 시간은 시작 시간보다 늦어야 합니다.' });
    }
  });
export type ScheduleEntryRequest = z.infer<typeof scheduleEntrySchema>;

// ---------- 응답 ----------

/** 메뉴의 느낌표에 쓰는 요약 */
export interface TeamSpaceOverviewDto {
  board: {
    /** 안 읽은 남의 글 수 */
    unreadPosts: number;
    /** 새 댓글이 달린 내 글 수 */
    newCommentPosts: number;
  };
  schedule: {
    /** 내가 마지막으로 본 뒤에 남이 올린 일정 수 */
    newEntries: number;
  };
}

export interface BoardPostSummaryDto {
  id: string;
  title: string;
  notice: boolean;
  authorId: string;
  authorNickname: string;
  createdAt: string;
  commentCount: number;
  /** 안 읽은 남의 글 */
  unread: boolean;
  /** 내 글에 새 댓글이 달렸다 */
  newComments: boolean;
}

/** 게시판 한 쪽. 공지 먼저(최신순), 그다음 나머지(최신순). */
export interface BoardPageDto {
  items: BoardPostSummaryDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  /** 팀 전체에서의 수(이 쪽만이 아니다): 안 읽은 남의 글 / 새 댓글이 달린 내 글 */
  unreadPosts: number;
  newCommentPosts: number;
}

export interface BoardCommentDto {
  id: string;
  authorId: string;
  authorNickname: string;
  character: Character;
  body: string;
  createdAt: string;
  mine: boolean;
  /** 댓글 쓴 사람 */
  canDelete: boolean;
  /** 내 글에 달린 댓글 중, 내가 이 글을 마지막으로 연 뒤에 남이 단 것 (이번 응답까지만 표시된다) */
  isNew: boolean;
}

export interface BoardPostDto {
  id: string;
  title: string;
  body: string;
  notice: boolean;
  authorId: string;
  /** `닉네임 (이름)` 또는 닉네임 */
  authorLabel: string;
  createdAt: string;
  /** 고친 적이 없으면 null */
  updatedAt: string | null;
  mine: boolean;
  /** 글쓴이만 */
  canEdit: boolean;
  /** 글쓴이 */
  canDelete: boolean;
  /** 오래된 것 먼저 */
  comments: BoardCommentDto[];
}

export interface ScheduleEntryDto {
  id: string;
  userId: string;
  nickname: string;
  /** 이름(실명). 없으면 null */
  name: string | null;
  character: Character;
  title: string;
  /** YYYY-MM-DD. 하루짜리면 둘이 같다 */
  startDate: string;
  endDate: string;
  allDay: boolean;
  /** HH:MM. 종일이면 null */
  startTime: string | null;
  endTime: string | null;
  createdAt: string;
  mine: boolean;
}

/** 한 달의 일정: 그 달과 하루라도 겹치는 것 모두. 시작일, 종일 먼저, 시작 시간, 만든 순. */
export interface ScheduleMonthDto {
  month: string;
  entries: ScheduleEntryDto[];
  /** 내가 일정 화면을 마지막으로 본 때(ISO). 본 적이 없으면 팀에 들어온 때. 새 일정 표시는 createdAt > seenAt 이고 남의 것일 때다 */
  seenAt: string;
}
