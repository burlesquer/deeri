import {
  accountDeleteSchema,
  characterUpdateSchema,
  passwordChangeSchema,
  profileUpdateSchema,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { AccountService } from './accountService.js';
import type { MeService } from './service.js';

/** 어느 스키마에도 loginId·slackId가 없다. 본문에 실어 보내도 버려지고, 둘을 바꾸는 라우트는 없다. */
export function registerMeRoutes(
  app: FastifyInstance,
  me: MeService,
  account: AccountService,
  auth: AuthService,
): void {
  app.get('/me', async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(me.describe(user));
  });

  app.put('/me/character', async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    const { character } = parseInput(characterUpdateSchema, request.body);
    return ok(me.updateCharacter(user, character));
  });

  app.put('/me/profile', limited(RATE_LIMITS.accountProfile), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(me.updateProfile(user, parseInput(profileUpdateSchema, request.body)));
  });

  app.put('/me/password', limited(RATE_LIMITS.accountPassword), async (request) => {
    const context = auth.authenticate(request.headers.authorization);
    const input = parseInput(passwordChangeSchema, request.body);
    await account.changePassword(context, input);
    return ok({ ok: true as const });
  });

  app.post('/me/delete', limited(RATE_LIMITS.accountDelete), async (request) => {
    const context = auth.authenticate(request.headers.authorization);
    const input = parseInput(accountDeleteSchema, request.body);
    await account.deleteAccount(context, input);
    return ok({ ok: true as const });
  });
}
