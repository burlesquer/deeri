import { asanaAccountSchema, asanaMeetingNotifySchema, asanaMeetingSeenSchema, asanaMeetingSyncSchema } from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { AsanaMeetingService } from './service.js';

/** 아사나 회의의 "봤다" 기록. 로그인한 누구나(팀이 없어도) 자기 것만 읽고 쓴다. */
export function registerAsanaMeetingRoutes(app: FastifyInstance, meetings: AsanaMeetingService, auth: AuthService): void {
  const limit = limited(RATE_LIMITS.asanaMeetings);

  app.post('/asana/meetings/sync', limit, async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(meetings.sync(user.id, parseInput(asanaMeetingSyncSchema, request.body).gids));
  });

  app.post('/asana/meetings/seen', limit, async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(meetings.markSeen(user.id, parseInput(asanaMeetingSeenSchema, request.body).gid));
  });

  app.put('/asana/account', limit, async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(meetings.saveAccount(user.id, parseInput(asanaAccountSchema, request.body).gid));
  });

  app.delete('/asana/account', limit, async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(meetings.removeAccount(user.id));
  });

  app.post('/asana/meetings/notify', limit, async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(meetings.notify(user.id, parseInput(asanaMeetingNotifySchema, request.body).gids));
  });
}
