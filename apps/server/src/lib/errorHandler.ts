import type { ErrorCode } from '@deeri/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { fail } from './envelope.js';
import { AppError, ERROR_SPECS } from './errors.js';

function statusCodeOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined;
  return typeof error.statusCode === 'number' ? error.statusCode : undefined;
}

/** Fastify·플러그인이 던진 4xx(깨진 JSON, 본문 초과, 요청 제한 등)를 우리 에러 코드로 옮긴다. */
function codeForClientError(status: number): ErrorCode {
  if (status === 404) return 'NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  return 'VALIDATION';
}

function sendFailure(reply: FastifyReply, status: number, code: ErrorCode, message?: string) {
  return reply.status(status).send(fail(code, message ?? ERROR_SPECS[code].message));
}

function handleError(error: unknown, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof AppError) {
    return sendFailure(reply, error.status, error.code, error.message);
  }
  const status = statusCodeOf(error);
  if (status !== undefined && status >= 400 && status < 500) {
    return sendFailure(reply, status, codeForClientError(status));
  }
  // 자세한 내용은 로그에만 남기고, 응답은 항상 같은 문구로 내보낸다.
  request.log.error({ err: error }, 'unhandled error');
  return sendFailure(reply, ERROR_SPECS.INTERNAL.status, 'INTERNAL');
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler(handleError);
  app.setNotFoundHandler((_request, reply) => sendFailure(reply, 404, 'NOT_FOUND'));
}
