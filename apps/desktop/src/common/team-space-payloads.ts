import { boardCommentSchema, boardPostSchema, scheduleEntrySchema, scheduleMonthSchema } from '@deeri/shared';
import { z } from 'zod';

/** 팀 게시판·일정: 렌더러가 보내는 요청 모양. (서버에는 id가 경로로, 나머지가 본문이나 쿼리로 간다.) */
const idSchema = z.string().min(1).max(100);

/** 게시판 한 쪽 */
export const boardPageInputSchema = z.object({ page: z.number().int().min(1).max(10_000) });
export type BoardPageInput = z.infer<typeof boardPageInputSchema>;

/** 글 한 건을 가리킨다(열기, 지우기). */
export const boardPostRefSchema = z.object({ id: idSchema });
export type BoardPostRefInput = z.infer<typeof boardPostRefSchema>;

/** 글 고치기: 어느 글인지와 새 값 */
export const boardPostUpdateSchema = z.object({ id: idSchema, post: boardPostSchema });
export type BoardPostUpdateInput = z.input<typeof boardPostUpdateSchema>;

/** 댓글 달기 */
export const boardCommentCreateSchema = z.object({ postId: idSchema, comment: boardCommentSchema });
export type BoardCommentCreateInput = z.input<typeof boardCommentCreateSchema>;

/** 댓글 한 건을 가리킨다(지우기). */
export const boardCommentRefSchema = z.object({ postId: idSchema, commentId: idSchema });
export type BoardCommentRefInput = z.infer<typeof boardCommentRefSchema>;

/** 한 달의 일정 */
export const scheduleMonthInputSchema = z.object({ month: scheduleMonthSchema });
export type ScheduleMonthInput = z.infer<typeof scheduleMonthInputSchema>;

/** 일정 한 건을 가리킨다(지우기). */
export const scheduleRefSchema = z.object({ id: idSchema });
export type ScheduleRefInput = z.infer<typeof scheduleRefSchema>;

/** 일정 고치기: 어느 일정인지와 새 값 */
export const scheduleUpdateSchema = z.object({ id: idSchema, entry: scheduleEntrySchema });
export type ScheduleUpdateInput = z.input<typeof scheduleUpdateSchema>;
