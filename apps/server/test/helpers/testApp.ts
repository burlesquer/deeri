import type { FastifyInstance } from 'fastify';
import type { ApiResponse, SessionResult, TeamDto, VerificationPurpose } from '@deeri/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildServer, type Server } from '../../src/app.js';
import { openDatabase, type Db } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrate.js';
import type {
  VerificationMessage,
  VerificationSender,
} from '../../src/features/verification/sender.js';

export class FakeSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  readonly notifications: { slackId: string; text: string }[] = [];
  failNext = false;
  failNotifications = false;

  async notify(slackId: string, text: string): Promise<void> {
    if (this.failNotifications) throw new Error('slack down');
    this.notifications.push({ slackId, text });
  }

  async send(message: VerificationMessage): Promise<{ devCode?: string }> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('slack down');
    }
    this.sent.push(message);
    return {};
  }

  lastCode(slackId: string): string {
    const found = [...this.sent].reverse().find((m) => m.slackId === slackId);
    if (!found) throw new Error(`no code sent to ${slackId}`);
    return found.code;
  }
}

/** 끝난 취합을 만들어 둔다. 엑셀은 취합이 끝난 뒤에만 받을 수 있다. userIds는 서명한 대상이다. */
export function seedEndedCollection(
  db: Db,
  now: number,
  teamId: string,
  feature: 'asset' | 'weekly-report' | 'welfare',
  scope = '',
  userIds: readonly string[] = [],
): void {
  const id = `ended-${feature}-${scope}-${teamId}`;
  db.prepare('INSERT INTO collections (id, team_id, feature, scope, requested_at, deadline) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    teamId,
    feature,
    scope,
    now - 2,
    now - 1,
  );
  const add = db.prepare('INSERT INTO collection_members (collection_id, user_id, signed_at) VALUES (?, ?, ?)');
  for (const userId of userIds) add.run(id, userId, now - 1);
}

export * from './welfareFakes.js';
import { FakeSlack } from './welfareFakes.js';

export interface FakeClock {
  now: () => number;
  advance: (ms: number) => void;
}

export function createFakeClock(start = Date.UTC(2026, 0, 1)): FakeClock {
  let current = start;
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
  };
}

export interface TestContext {
  app: FastifyInstance;
  db: Db;
  sender: FakeSender;
  clock: FakeClock;
  slack: FakeSlack;
  /** 캡처 PNG가 저장되는 임시 폴더 (앱을 닫으면 지워진다) */
  capturesDir: string;
  /** 예약 작업 (브리핑, 정리) */
  welfare: Server['welfare'];
  /** 자동 취합 요청 (복후비, 자산, 주간보고서 순) */
  autoCollections: Server['autoCollections'];
}

/** 테스트 전용 고정 암호화 키 */
export const TEST_WELFARE_KEY = Buffer.alloc(32, 7);

export interface TestAppOptions {
  /** 리버스 프록시 뒤에 있는 것처럼 X-Forwarded-For를 믿는다. */
  trustProxy?: boolean;
  rateLimit?: boolean;
  start?: number;
  /** 운영자의 로그인 아이디. 없으면 운영자가 없다. */
  operatorLoginId?: string;
}

export async function createTestApp(
  options: TestAppOptions = {},
): Promise<TestContext> {
  const db = openDatabase(':memory:');
  migrate(db);
  const sender = new FakeSender();
  const clock = createFakeClock(options.start);
  const slack = new FakeSlack();
  const capturesDir = mkdtempSync(join(tmpdir(), 'deeri-test-captures-'));
  const { app, welfare, autoCollections } = await buildServer({
    db,
    sender,
    clock: clock.now,
    logger: false,
    rateLimit: options.rateLimit ?? false,
    ...(options.trustProxy ? { trustProxy: true } : {}),
    ...(options.operatorLoginId ? { operatorLoginId: options.operatorLoginId } : {}),
    welfare: {
      capturesDir,
      secretKey: TEST_WELFARE_KEY,
      slackVerifier: slack,
      slackSenderFor: (token) => slack.senderFor(token),
    },
  });
  app.addHook('onClose', async () => rmSync(capturesDir, { recursive: true, force: true }));
  return { app, db, sender, clock, slack, capturesDir, welfare, autoCollections };
}

export interface CallResult<T> {
  status: number;
  body: ApiResponse<T>;
}

export async function call<T = unknown>(
  ctx: TestContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  options: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
): Promise<CallResult<T>> {
  const res = await ctx.app.inject({
    method,
    url,
    ...(options.body !== undefined ? { payload: options.body as object } : {}),
    headers: { ...options.headers, ...(options.token ? { authorization: `Bearer ${options.token}` } : {}) },
  });
  return { status: res.statusCode, body: res.json() as ApiResponse<T> };
}

/** 성공 응답의 data를 꺼낸다. 실패면 테스트를 깨뜨린다. */
export function dataOf<T>(result: CallResult<T>): T {
  if (!result.body.success) {
    throw new Error(`expected success, got ${result.status} ${JSON.stringify(result.body.error)}`);
  }
  return result.body.data;
}

export function errorCodeOf(result: CallResult<unknown>): string | null {
  return result.body.success ? null : result.body.error.code;
}

const THROTTLE_SKIP_MS = 31_000;

/** 인증번호 요청 → 확인까지 마치고 verificationToken을 돌려준다. */
export async function verify(
  ctx: TestContext,
  slackId: string,
  purpose: VerificationPurpose = 'signup',
): Promise<string> {
  ctx.clock.advance(THROTTLE_SKIP_MS);
  dataOf(await call(ctx, 'POST', '/auth/verification/request', { body: { slackId, purpose } }));
  const code = ctx.sender.lastCode(slackId);
  const confirmed = await call<{ verificationToken: string }>(
    ctx,
    'POST',
    '/auth/verification/confirm',
    { body: { slackId, purpose, code } },
  );
  return dataOf(confirmed).verificationToken;
}

export const PASSWORD = 'correct-horse-9';
export const DEPARTMENT = '테스트본부';

/** 이름(실명)을 따로 주지 않으면 로그인 아이디의 글자만으로 만든다. 예: manager_1 -> 'Name manager' */
export const realNameFor = (loginId: string): string =>
  `Name ${loginId.replace(/[^a-zA-Z]/g, ' ').trim()}`.slice(0, 20).trim();

/** 닉네임을 주지 않으면 로그인 아이디(앞 12자)를 닉네임으로 쓴다. */
export async function signupPersonal(
  ctx: TestContext,
  slackId: string,
  loginId: string,
  nickname: string = loginId.slice(0, 12),
  name: string = realNameFor(loginId),
): Promise<SessionResult> {
  const verificationToken = await verify(ctx, slackId);
  const res = await call<SessionResult>(ctx, 'POST', '/auth/signup', {
    body: { verificationToken, loginId, nickname, name, password: PASSWORD },
  });
  return dataOf(res);
}

/** 가입한 뒤 팀을 만든다. 만든 사람이 관리자다. */
export async function createTeamWithAdmin(
  ctx: TestContext,
  slackId: string,
  loginId: string,
  teamName: string,
  department: string = DEPARTMENT,
): Promise<{ code: string; team: TeamDto; admin: SessionResult }> {
  const admin = await signupPersonal(ctx, slackId, loginId);
  const team = dataOf(
    await call<TeamDto>(ctx, 'POST', '/teams/create', {
      token: admin.token,
      body: { department, name: teamName },
    }),
  );
  return { code: team.code, team, admin };
}

/** 테스트 편의: 팀 코드로 팀 id를 찾는다. (API에는 이런 경로가 없다.) */
export function teamIdOf(ctx: TestContext, teamCode: string): string {
  const row = ctx.db.prepare('SELECT id FROM teams WHERE code = ?').get(teamCode);
  if (!row) throw new Error(`no team with code ${teamCode}`);
  return String(row['id']);
}

/** 가입 → 팀 가입 요청 → 관리자 승인까지 마친다. 실패하면 테스트를 깨뜨린다. */
export async function signupAndJoin(
  ctx: TestContext,
  slackId: string,
  loginId: string,
  teamCode: string,
  adminToken: string,
): Promise<SessionResult> {
  const session = await signupPersonal(ctx, slackId, loginId);
  dataOf(
    await call(ctx, 'POST', '/teams/join', {
      token: session.token,
      body: { teamId: teamIdOf(ctx, teamCode) },
    }),
  );
  dataOf(
    await call(ctx, 'POST', '/teams/mine/requests/approve', {
      token: adminToken,
      body: { userId: session.user.id },
    }),
  );
  return session;
}

/**
 * 어떤 경로를 거쳐도 지켜져야 하는 것:
 * 팀에는 그 팀의 멤버인 관리자·복후비 관리자·자산 관리자·주차 관리자·주간보고서 관리자가 정확히 한 명씩 있고, 개인 자산과 주차 신청은 그 팀에 있는 사람 것뿐이고, 없는 팀을 가리키는 사용자·요청이 없고,
 * 팀이 있는 사용자는 대기 요청이 없다.
 */
export function teamInvariantViolations(db: Db): string[] {
  const rows = (sql: string) => db.prepare(sql).all();
  // 팀 자산이 생기기 전 버전에 멈춰 둔 DB(마이그레이션 테스트)에서는 자산 쪽 검사를 건너뛴다.
  const hasAssets = rows(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'asset_items'`).length > 0;
  const assetProblems: [string, string][] = [
    [
      'team whose asset manager is not one of its members',
      `SELECT t.id FROM teams t LEFT JOIN users m ON m.id = t.asset_manager_user_id
       WHERE m.id IS NULL OR m.team_id IS NOT t.id`,
    ],
    [
      'personal asset of someone who is not in that team',
      `SELECT a.owner_user_id FROM asset_items a LEFT JOIN users u ON u.id = a.owner_user_id
       WHERE a.owner_user_id IS NOT NULL AND (u.id IS NULL OR u.team_id IS NOT a.team_id)`,
    ],
  ];
  // 주차가 생기기 전 버전에 멈춰 둔 DB에서는 주차 쪽 검사를 건너뛴다.
  const hasParking = rows(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'parking_requests'`).length > 0;
  const parkingProblems: [string, string][] = [
    [
      'team whose parking manager is not one of its members',
      `SELECT t.id FROM teams t LEFT JOIN users m ON m.id = t.parking_manager_user_id
       WHERE m.id IS NULL OR m.team_id IS NOT t.id`,
    ],
    [
      'parking request of, or decided by, someone who is not in that team',
      `SELECT p.id FROM parking_requests p
       LEFT JOIN users r ON r.id = p.requester_user_id
       LEFT JOIN users d ON d.id = p.decided_by_user_id
       WHERE r.team_id IS NOT p.team_id OR (p.decided_by_user_id IS NOT NULL AND d.team_id IS NOT p.team_id)`,
    ],
  ];
  // 주간보고서 관리자가 생기기 전 버전에 멈춰 둔 DB에서는 건너뛴다.
  const hasWeeklyReport =
    rows(`SELECT 1 FROM pragma_table_info('teams') WHERE name = 'weekly_report_manager_user_id'`).length > 0;
  const weeklyReportProblems: [string, string][] = [
    [
      'team whose weekly report manager is not one of its members',
      `SELECT t.id FROM teams t LEFT JOIN users m ON m.id = t.weekly_report_manager_user_id
       WHERE m.id IS NULL OR m.team_id IS NOT t.id`,
    ],
  ];
  const problems: [string, string][] = [
    [
      'team whose admin is not one of its members',
      `SELECT t.id FROM teams t LEFT JOIN users a ON a.id = t.admin_user_id
       WHERE a.id IS NULL OR a.team_id IS NOT t.id`,
    ],
    [
      'user pointing at a missing team',
      `SELECT u.id FROM users u WHERE u.team_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM teams t WHERE t.id = u.team_id)`,
    ],
    [
      'join request for a missing team or user',
      `SELECT r.user_id FROM team_join_requests r
       WHERE NOT EXISTS (SELECT 1 FROM teams t WHERE t.id = r.team_id)
          OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = r.user_id)`,
    ],
    [
      'join request from a user who already has a team',
      `SELECT r.user_id FROM team_join_requests r JOIN users u ON u.id = r.user_id
       WHERE u.team_id IS NOT NULL`,
    ],
    [
      'team whose welfare manager is not one of its members',
      `SELECT t.id FROM teams t LEFT JOIN users m ON m.id = t.welfare_manager_user_id
       WHERE m.id IS NULL OR m.team_id IS NOT t.id`,
    ],
    ...(hasAssets ? assetProblems : []),
    ...(hasParking ? parkingProblems : []),
    ...(hasWeeklyReport ? weeklyReportProblems : []),
    ['foreign key violation', 'PRAGMA foreign_key_check'],
  ];
  return problems.filter(([, sql]) => rows(sql).length > 0).map(([label]) => label);
}
