import {
  loginIdCheckSchema,
  loginSchema,
  passwordResetSchema,
  signupSchema,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/envelope.js';
import { parseInput } from '../../lib/validate.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import type { AuthService } from './service.js';

export function registerAuthRoutes(app: FastifyInstance, auth: AuthService): void {
  app.post('/auth/login-id/check', limited(RATE_LIMITS.loginIdCheck), async (request) => {
    const input = parseInput(loginIdCheckSchema, request.body);
    return ok(auth.checkLoginId(input));
  });

  app.post('/auth/signup', limited(RATE_LIMITS.signup), async (request) => {
    const input = parseInput(signupSchema, request.body);
    return ok(await auth.signup(input));
  });

  app.post('/auth/login', limited(RATE_LIMITS.login), async (request) => {
    const input = parseInput(loginSchema, request.body);
    return ok(await auth.login(input));
  });

  app.post('/auth/logout', async (request) => {
    auth.logout(auth.authenticate(request.headers.authorization));
    return ok({ ok: true as const });
  });

  app.post('/auth/password/reset', limited(RATE_LIMITS.passwordReset), async (request) => {
    const input = parseInput(passwordResetSchema, request.body);
    await auth.resetPassword(input);
    return ok({ ok: true as const });
  });
}
