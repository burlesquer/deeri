import {
  feedbackCreateSchema,
  feedbackMessageSchema,
  operatorPageQuerySchema,
  type SupportOverviewDto,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { NoticeService } from '../notices/service.js';
import type { FeedbackService } from './service.js';

const idParamsSchema = z.object({ id: z.string().min(1).max(100) });
const messageParamsSchema = idParamsSchema.extend({ messageId: z.coerce.number().int().positive() });

/**
 * 내 의견: 목록, 보내기, 타래 읽기, 이어 쓰기, 지우기(타래 전체나 내 글 하나). 로그인한 누구나(팀이 없어도) 쓴다.
 * 모두 로그인한 사람의 타래만 다룬다. 메뉴의 느낌표(/support/overview)도 여기에 둔다.
 */
export function registerFeedbackRoutes(
  app: FastifyInstance,
  services: { feedback: FeedbackService; notices: NoticeService },
  auth: AuthService,
): void {
  const { feedback, notices } = services;
  const read = limited(RATE_LIMITS.supportRead);
  const write = limited(RATE_LIMITS.feedbackSend);
  const userIdOf = (authorization: string | undefined): string => auth.authenticate(authorization).user.id;
  const idOf = (params: unknown): string => parseInput(idParamsSchema, params).id;

  app.get('/support/overview', read, async (request) => {
    const userId = userIdOf(request.headers.authorization);
    const overview: SupportOverviewDto = {
      unreadNotices: notices.active(userId).unreadCount,
      unreadReplies: feedback.unreadCount(userId),
    };
    return ok(overview);
  });

  app.get('/feedback', read, async (request) => {
    const userId = userIdOf(request.headers.authorization);
    return ok(feedback.mine(userId, parseInput(operatorPageQuerySchema, request.query).page));
  });

  app.post('/feedback', write, async (request) => {
    const userId = userIdOf(request.headers.authorization);
    return ok(feedback.send(userId, parseInput(feedbackCreateSchema, request.body)));
  });

  app.get('/feedback/:id', read, async (request) =>
    ok(feedback.openMine(userIdOf(request.headers.authorization), idOf(request.params))),
  );

  app.post('/feedback/:id/messages', write, async (request) => {
    const userId = userIdOf(request.headers.authorization);
    return ok(feedback.append(userId, idOf(request.params), parseInput(feedbackMessageSchema, request.body).body));
  });

  app.delete('/feedback/:id', write, async (request) =>
    ok(feedback.removeMine(userIdOf(request.headers.authorization), idOf(request.params))),
  );

  app.delete('/feedback/:id/messages/:messageId', write, async (request) => {
    const userId = userIdOf(request.headers.authorization);
    const { id, messageId } = parseInput(messageParamsSchema, request.params);
    return ok(feedback.removeMyMessage(userId, id, messageId));
  });
}
