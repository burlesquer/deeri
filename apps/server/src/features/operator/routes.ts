import { feedbackMessageSchema, noticeSchema, operatorPageQuerySchema } from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { FeedbackService } from '../feedback/service.js';
import type { NoticeService } from '../notices/service.js';
import type { OperatorAccess } from './access.js';
import type { OperatorStatusService } from './statusService.js';

const idParamsSchema = z.object({ id: z.string().min(1).max(100) });
const messageParamsSchema = idParamsSchema.extend({ messageId: z.coerce.number().int().positive() });

export interface OperatorRouteServices {
  access: OperatorAccess;
  notices: NoticeService;
  feedback: FeedbackService;
  status: OperatorStatusService;
}

/**
 * 운영 화면(/operator/*). 모든 라우트가 맨 먼저 운영자인지 확인한다(아니면 FORBIDDEN).
 * 여기서 내려가는 것은 공지, 보낸 사람을 뺀 의견, 수 집계와 팀원의 앱 버전뿐이다. 팀원의 결제 내역·캡처·카드번호·팀 글을 읽는 라우트는 두지 않는다.
 */
export function registerOperatorRoutes(app: FastifyInstance, services: OperatorRouteServices, auth: AuthService): void {
  const { access, notices, feedback, status } = services;
  const read = limited(RATE_LIMITS.operatorRead);
  const write = limited(RATE_LIMITS.operatorWrite);

  const operatorOf = (authorization: string | undefined): UserRecord => {
    const { user } = auth.authenticate(authorization);
    access.require(user);
    return user;
  };
  const idOf = (params: unknown): string => parseInput(idParamsSchema, params).id;
  const pageOf = (query: unknown): number => parseInput(operatorPageQuerySchema, query).page;

  // ---------- 공지 ----------

  app.get('/operator/notices', read, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(notices.page(pageOf(request.query)));
  });

  app.post('/operator/notices', write, async (request) => {
    const operator = operatorOf(request.headers.authorization);
    return ok(notices.create(operator.id, parseInput(noticeSchema, request.body)));
  });

  app.put('/operator/notices/:id', write, async (request) => {
    const operator = operatorOf(request.headers.authorization);
    return ok(notices.update(operator.id, idOf(request.params), parseInput(noticeSchema, request.body)));
  });

  app.post('/operator/notices/:id/withdraw', write, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(notices.withdraw(idOf(request.params)));
  });

  app.delete('/operator/notices/:id', write, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(notices.remove(idOf(request.params)));
  });

  // ---------- 의견함 ----------

  app.get('/operator/feedback', read, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(feedback.page(pageOf(request.query)));
  });

  // 타래를 열면 그때까지의 글을 본 것이 된다.
  app.get('/operator/feedback/:id', read, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(feedback.open(idOf(request.params)));
  });

  app.post('/operator/feedback/:id/messages', write, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(feedback.reply(idOf(request.params), parseInput(feedbackMessageSchema, request.body).body));
  });

  app.delete('/operator/feedback/:id', write, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(feedback.removeByOperator(idOf(request.params)));
  });

  app.delete('/operator/feedback/:id/messages/:messageId', write, async (request) => {
    operatorOf(request.headers.authorization);
    const { id, messageId } = parseInput(messageParamsSchema, request.params);
    return ok(feedback.removeOperatorMessage(id, messageId));
  });

  // ---------- 현황 ----------

  app.get('/operator/status', read, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(status.status());
  });

  app.get('/operator/teams', read, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(status.teams(pageOf(request.query)));
  });

  // 팀원의 정보(팀 화면의 팀원 정보와 같다)와 앱 버전·OS. 계정 번호와 로그인 아이디는 내려가지 않는다.
  app.get('/operator/teams/:id/members', read, async (request) => {
    operatorOf(request.headers.authorization);
    return ok(status.teamMembers(idOf(request.params), pageOf(request.query)));
  });
}
