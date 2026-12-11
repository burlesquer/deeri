import { verificationConfirmSchema, verificationRequestSchema } from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/envelope.js';
import { parseInput } from '../../lib/validate.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import type { VerificationService } from './service.js';

export function registerVerificationRoutes(
  app: FastifyInstance,
  verification: VerificationService,
): void {
  app.post(
    '/auth/verification/request',
    limited(RATE_LIMITS.verificationRequest),
    async (request) => {
      const input = parseInput(verificationRequestSchema, request.body);
      return ok(await verification.request(input, request.log));
    },
  );

  app.post(
    '/auth/verification/confirm',
    limited(RATE_LIMITS.verificationConfirm),
    async (request) => {
      const input = parseInput(verificationConfirmSchema, request.body);
      return ok(verification.confirm(input));
    },
  );
}
