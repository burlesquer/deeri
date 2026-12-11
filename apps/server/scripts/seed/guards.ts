import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { LATEST_SCHEMA_VERSION } from '../../src/db/migrate.js';

type Env = Record<string, string | undefined>;

export type EnvironmentCheck =
  | { allowed: true; databasePath: string }
  | { allowed: false; reason: string };

const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', '::1', 'localhost'];
// 서버(src/config.ts)의 기본값과 같아야 한다.
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_DATABASE_PATH = './data/deeri.sqlite';

const valueOf = (env: Env, key: string): string | undefined => {
  const value = env[key]?.trim();
  return value === undefined || value === '' ? undefined : value;
};

/**
 * 시드는 개발 전용이다. 운영처럼 보이는 환경에서는 어떤 옵션으로도 실행되지 않는다.
 * 거절 이유는 한 줄로 돌려준다(토큰 값은 절대 넣지 않는다).
 */
export function checkEnvironment(env: Env, flags: { forceLocal: boolean }): EnvironmentCheck {
  if (valueOf(env, 'NODE_ENV') === 'production') {
    return { allowed: false, reason: 'NODE_ENV=production: seed data is development-only and never runs in production.' };
  }
  const host = valueOf(env, 'HOST') ?? DEFAULT_HOST;
  if (!LOOPBACK_HOSTS.includes(host.toLowerCase())) {
    return { allowed: false, reason: `HOST=${host} is not loopback: seed data is only for a server on your own machine (127.0.0.1 / ::1 / localhost).` };
  }
  if (valueOf(env, 'SLACK_BOT_TOKEN') !== undefined && !flags.forceLocal) {
    return {
      allowed: false,
      reason:
        'SLACK_BOT_TOKEN is set, so this could be a real setup. The seed script never calls Slack; if this is your own machine, run it again with --force-local (npm run seed -w @deeri/server -- --force-local).',
    };
  }
  return { allowed: true, databasePath: valueOf(env, 'DATABASE_PATH') ?? DEFAULT_DATABASE_PATH };
}

const START_SERVER_HINT = 'Start the server once first (npm run dev -w @deeri/server), then run the seed again.';

/** 시드는 DB를 만들거나 마이그레이션하지 않는다. 문제가 있으면 이유를, 없으면 null을 돌려준다. */
export function databaseProblem(path: string): string | null {
  if (!existsSync(path)) return `No database at ${path}. ${START_SERVER_HINT}`;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const version = Number(db.prepare('PRAGMA user_version').get()?.['user_version']);
    if (version === LATEST_SCHEMA_VERSION) return null;
    return `Database at ${path} is at schema version ${version}, expected ${LATEST_SCHEMA_VERSION}. ${START_SERVER_HINT}`;
  } finally {
    db.close();
  }
}
