import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { NoticeService } from './service.js';

const idParamsSchema = z.object({ id: z.string().min(1).max(100) });

/** 공지 읽기. 로그인한 누구나(팀이 없어도) 쓴다. 쓰고 고치는 쪽은 operator/routes.ts에 있다. */
export function registerNoticeRoutes(app: FastifyInstance, notices: NoticeService, auth: AuthService): void {
  const limit = limited(RATE_LIMITS.supportRead);

  app.get('/notices', limit, async (request) =>
    ok(notices.active(auth.authenticate(request.headers.authorization).user.id)),
  );

  app.post('/notices/seen', limit, async (request) =>
    ok(notices.markSeen(auth.authenticate(request.headers.authorization).user.id)),
  );

  // 목록에서 눌러 연 공지 하나만 읽은 것으로 한다.
  app.post('/notices/:id/seen', limit, async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(notices.markOneSeen(user.id, parseInput(idParamsSchema, request.params).id));
  });
}
