import { CLIENT_HEADER, parseClientHeader, type ClientReport } from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import { MINUTE_MS, type Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';

const REPORT_INTERVAL_MS = 60 * MINUTE_MS;

export interface ClientVersionRepository {
  /** 사람과 OS마다 한 줄. 한 시간에 한 번만 적고, 그 OS의 버전이 바뀌었으면 곧바로 적는다. */
  report(userId: string, report: ClientReport, at: number): void;
}

export function createClientVersionRepository(db: Db): ClientVersionRepository {
  return {
    report: (userId, { version, os }, at) => {
      db.prepare(
        `INSERT INTO client_versions (user_id, os, version, reported_at) VALUES (:user, :os, :version, :at)
         ON CONFLICT (user_id, os) DO UPDATE SET version = excluded.version, reported_at = excluded.reported_at
         WHERE version <> excluded.version OR excluded.reported_at - reported_at >= :interval`,
      ).run({ user: userId, version, os, at, interval: REPORT_INTERVAL_MS });
    },
  };
}

/**
 * 앱이 요청마다 붙이는 X-Deeri-Client(버전; OS)를 읽어 사람과 OS마다 마지막 값을 적어 둔다. 운영 화면의 현황에만 쓴다.
 * 형식이 조금이라도 다르면 무시한다. 로그인하지 않은 요청에서는 적지 않는다.
 * 기록하지 못해도 요청은 그대로 처리한다.
 */
export function registerClientReportHook(
  app: FastifyInstance,
  deps: { auth: AuthService; versions: ClientVersionRepository; clock: Clock },
): void {
  const { auth, versions, clock } = deps;
  app.addHook('onRequest', async (request) => {
    const report = parseClientHeader(request.headers[CLIENT_HEADER]);
    if (!report || !request.headers.authorization) return;
    try {
      versions.report(auth.authenticate(request.headers.authorization).user.id, report, clock());
    } catch (error) {
      // 로그인이 풀린 요청이면 라우트가 401로 답한다. 그 밖의 실패는 현황 숫자만 늦어지므로 경고로 남기고 넘어간다.
      if (!(error instanceof Error && error.name === 'AppError')) request.log.warn({ err: error }, 'client report failed');
    }
  });
}
