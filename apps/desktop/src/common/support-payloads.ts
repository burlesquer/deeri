import { feedbackBodySchema, noticeSchema } from '@deeri/shared';
import { z } from 'zod';

/** 공지·의견·운영 화면: 렌더러가 보내는 요청 모양. (서버에는 id가 경로로, 나머지가 본문이나 쿼리로 간다.) */
const idSchema = z.string().min(1).max(100);

/** 목록 한 쪽 */
export const pageInputSchema = z.object({ page: z.number().int().min(1).max(100_000) });
export type PageInput = z.infer<typeof pageInputSchema>;

/** 하나를 가리킨다(열기, 내리기, 지우기). */
export const refInputSchema = z.object({ id: idSchema });
export type RefInput = z.infer<typeof refInputSchema>;

/** 의견의 글 하나를 가리킨다(지우기). 보낸 사람과 운영자가 함께 쓴다. */
export const feedbackMessageRefInputSchema = z.object({ id: idSchema, messageId: z.number().int().positive() });
export type FeedbackMessageRefInput = z.infer<typeof feedbackMessageRefInputSchema>;

/** 의견 보내기: 내용만 받는다. 운영체제는 메인 프로세스가 붙인다. */
export const feedbackSendInputSchema = z.object({ body: feedbackBodySchema });
export type FeedbackSendInput = z.input<typeof feedbackSendInputSchema>;

/** 이어 쓰기와 운영자의 답글: 어느 의견인지와 덧붙일 글 */
export const feedbackWriteInputSchema = z.object({ id: idSchema, body: feedbackBodySchema });
export type FeedbackWriteInput = z.input<typeof feedbackWriteInputSchema>;

/** 공지 고치기: 어느 공지인지와 새 값 */
export const noticeUpdateInputSchema = z.object({ id: idSchema, notice: noticeSchema });
export type NoticeUpdateInput = z.input<typeof noticeUpdateInputSchema>;

/** 팀원별 버전 한 쪽 */
export const teamMembersInputSchema = z.object({ id: idSchema, page: pageInputSchema.shape.page });
export type TeamMembersInput = z.infer<typeof teamMembersInputSchema>;
