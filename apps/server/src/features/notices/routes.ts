import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import type { AuthService } from '../auth/service.js';
import type { NoticeService } from './service.js';

/** 공지 읽기. 로그인한 누구나(팀이 없어도) 쓴다. 쓰고 고치는 쪽은 operator/routes.ts에 있다. */
export function registerNoticeRoutes(app: FastifyInstance, notices: NoticeService, auth: AuthService): void {
  const limit = limited(RATE_LIMITS.supportRead);

  app.get('/notices', limit, async (request) =>
    ok(notices.active(auth.authenticate(request.headers.authorization).user.id)),
  );

  app.post('/notices/seen', limit, async (request) =>
    ok(notices.markSeen(auth.authenticate(request.headers.authorization).user.id)),
  );
}
