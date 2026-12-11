import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  loginIdSchema,
  nicknameSchema,
  slackIdSchema,
  type SessionResult,
  type TeamDto,
  type TeamSearchResult,
  type UserDto,
} from '@deeri/shared';
import { clearSeed } from '../scripts/seed/clear.js';
import { checkEnvironment, databaseProblem } from '../scripts/seed/guards.js';
import { buildPlan, SEED_PASSWORD } from '../scripts/seed/plan.js';
import { seedDatabase, SeedCollisionError } from '../scripts/seed/seed.js';
import { openDatabase, type Db } from '../src/db/connection.js';
import { LATEST_SCHEMA_VERSION, migrate } from '../src/db/migrate.js';
import { hashPassword } from '../src/lib/crypto.js';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  PASSWORD,
  signupAndJoin,
  signupPersonal,
  teamInvariantViolations,
  type TestContext,
} from './helpers/testApp.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const TABLES = [
  'users',
  'teams',
  'sessions',
  'team_join_requests',
  'team_code_failures',
  'login_failures',
  'verification_codes',
  'verification_tokens',
  'verification_events',
] as const;

let passwordHash = '';
let ctx: TestContext;

beforeAll(async () => {
  passwordHash = await hashPassword(SEED_PASSWORD);
});
beforeEach(async () => {
  ctx = await createTestApp();
});
afterEach(async () => {
  await ctx.app.close();
});

const seed = (now = ctx.clock.now()) => seedDatabase(ctx.db, { now, passwordHash });
/** 모든 테이블의 모든 행. 비교하면 "아무것도 바뀌지 않았다"를 확인할 수 있다. */
const snapshot = (db: Db = ctx.db) =>
  Object.fromEntries(
    TABLES.map((table) => [
      table,
      db
        .prepare(`SELECT * FROM ${table}`)
        .all()
        .map((row) => JSON.stringify(row))
        .sort(),
    ]),
  );
const counts = () =>
  Object.fromEntries(TABLES.map((table) => [table, snapshot()[table]?.length ?? 0]));
const login = (loginId: string, password = SEED_PASSWORD) =>
  call<SessionResult>(ctx, 'POST', '/auth/login', { body: { loginId, password } });
const tokenOf = async (loginId: string) => dataOf(await login(loginId)).token;
const get = async <T>(url: string, token: string) => dataOf(await call<T>(ctx, 'GET', url, { token }));

describe('seed plan', () => {
  const plan = buildPlan();

  test('every seed account is recognisable and still valid for the app', () => {
    for (const user of plan.users) {
      expect(user.slackId).toMatch(/^U0SEED\d{4}$/);
      expect(user.loginId).toMatch(/^seed_/);
      expect(slackIdSchema.safeParse(user.slackId).success).toBe(true);
      expect(loginIdSchema.safeParse(user.loginId).success).toBe(true);
      expect(nicknameSchema.safeParse(user.nickname)).toMatchObject({
        success: true,
        data: user.nickname,
      });
      expect(user.nickname).toMatch(/[가-힣]/);
    }
    expect(new Set(plan.users.map((u) => u.slackId)).size).toBe(plan.users.length);
    expect(new Set(plan.users.map((u) => u.loginId)).size).toBe(plan.users.length);
  });

  test('several nicknames are shared on purpose, also inside one team and among its requesters', () => {
    const nicknameOf = new Map(plan.users.map((u) => [u.loginId, u.nickname]));
    const duplicatesIn = (loginIds: string[]) => {
      const names = loginIds.map((loginId) => nicknameOf.get(loginId));
      return names.length - new Set(names).size;
    };
    const design = plan.teams.find((team) => team.name === '디자인팀');

    expect(duplicatesIn(plan.users.map((u) => u.loginId))).toBeGreaterThanOrEqual(10);
    expect(duplicatesIn([design?.adminLoginId ?? '', ...(design?.memberLoginIds ?? [])])).toBeGreaterThanOrEqual(3);
    expect(nicknameOf.get('seed_admin')).toBe('김관리');
    expect([...nicknameOf.values()].some((name) => name.length === 12)).toBe(true);
  });

  test('characters vary widely', () => {
    const distinct = new Set(plan.users.map((u) => JSON.stringify(u.character)));

    expect(distinct.size).toBeGreaterThanOrEqual(plan.users.length - 2);
  });
});

describe('seedDatabase', () => {
  test('seed_admin can log in and sees 20 members and 7 pending requests', async () => {
    seed();
    const token = await tokenOf('seed_admin');

    const team = await get<TeamDto>('/teams/mine', token);

    expect(team.name).toBe('디자인팀');
    expect(team.members).toHaveLength(20);
    expect(team.members[0]).toMatchObject({ nickname: '김관리', role: 'admin' });
    expect(JSON.stringify(team)).not.toContain('seed_');
    expect(team.members.filter((m) => m.role === 'admin')).toHaveLength(1);
    expect(team.joinRequests).toHaveLength(7);
    expect(new Set(team.members.map((m) => m.joinedAt)).size).toBeGreaterThan(10);
    expect(new Set(team.joinRequests.map((r) => r.requestedAt)).size).toBe(7);
  });

  test('the named accounts are in the states they demonstrate', async () => {
    seed();
    const me = async (loginId: string) => get<UserDto>('/me', await tokenOf(loginId));

    expect((await me('seed_member')).team).toMatchObject({ name: '디자인팀', role: 'member' });
    expect(await me('seed_free')).toMatchObject({ team: null, pendingJoin: null });
    expect(await me('seed_waiting')).toMatchObject({
      team: null,
      pendingJoin: { teamName: '디자인팀' },
    });
    const solo = await get<TeamDto>('/teams/mine', await tokenOf('seed_solo'));
    expect(solo.name).toBe('혼자팀');
    expect(solo.members.map((m) => [m.nickname, m.role])).toEqual([['박혼자', 'admin']]);
  });

  test('searching 개발 gives 9 teams over 2 pages, two sharing a name with different masked codes', async () => {
    seed();
    const token = await tokenOf('seed_free');

    const first = await get<TeamSearchResult>('/teams/search?q=%EA%B0%9C%EB%B0%9C', token);
    const second = await get<TeamSearchResult>('/teams/search?q=%EA%B0%9C%EB%B0%9C&page=2', token);

    expect(first).toMatchObject({ total: 9, pageCount: 2 });
    const all = [...first.items, ...second.items];
    expect(all).toHaveLength(9);
    for (const item of all) {
      expect(item.memberCount).toBeGreaterThanOrEqual(1);
      expect(item.memberCount).toBeLessThanOrEqual(6);
    }
    expect(new Set(all.map((t) => t.memberCount)).size).toBeGreaterThanOrEqual(4);
    const names = all.map((t) => t.name);
    const duplicated = names.filter((name, index) => names.indexOf(name) !== index);
    expect(duplicated).toHaveLength(1);
    const twins = all.filter((t) => t.name === duplicated[0]);
    expect(twins[0]?.maskedCode).not.toBe(twins[1]?.maskedCode);
  });

  test('dates are spread over past weeks and never in the future', () => {
    const now = ctx.clock.now();
    seed(now);

    const joined = ctx.db
      .prepare('SELECT joined_at FROM users WHERE joined_at IS NOT NULL')
      .all()
      .map((row) => Number(row['joined_at']));

    expect(Math.max(...joined)).toBeLessThanOrEqual(now);
    expect(Math.min(...joined)).toBeLessThan(now - 14 * DAY_MS);
  });

  test('team invariants hold after seeding', () => {
    seed();

    expect(teamInvariantViolations(ctx.db)).toEqual([]);
  });

  test('seed accounts from before nicknames get their Korean nickname on the next run; a changed one is kept', () => {
    seed();
    // 닉네임 마이그레이션이 남긴 모양(로그인 아이디 앞 12자)으로 되돌린다. 하나는 사람이 직접 바꾼 것으로 둔다.
    ctx.db
      .prepare("UPDATE users SET nickname = substr(login_id, 1, 12) WHERE slack_id LIKE 'U0SEED%'")
      .run();
    ctx.db.prepare("UPDATE users SET nickname = '직접 바꿈' WHERE login_id = 'seed_member'").run();

    const again = seed();

    const nicknameOf = (loginId: string) =>
      ctx.db.prepare('SELECT nickname FROM users WHERE login_id = ?').get(loginId)?.['nickname'];
    expect(again.users.created).toBe(0);
    expect(nicknameOf('seed_admin')).toBe('김관리');
    expect(nicknameOf('seed_design_01')).toBe('열두글자닉네임테스트용임');
    expect(nicknameOf('seed_member')).toBe('직접 바꿈');
  });

  test('is idempotent: a second run creates nothing and changes nothing', () => {
    const first = seed();
    const before = snapshot();

    const second = seed(ctx.clock.now() + 3 * DAY_MS);

    expect(first.users.created).toBe(buildPlan().users.length);
    expect(first.users.skipped).toBe(0);
    expect(second).toEqual({
      users: { created: 0, skipped: first.users.created },
      teams: { created: 0, skipped: first.teams.created },
      memberships: { created: 0, skipped: first.memberships.created },
      joinRequests: { created: 0, skipped: first.joinRequests.created },
    });
    expect(snapshot()).toEqual(before);
  });

  test('a later run fills in only what is missing', () => {
    seed();
    ctx.db.prepare("DELETE FROM users WHERE login_id = 'seed_free'").run();

    const again = seed();

    expect(again.users).toMatchObject({ created: 1 });
    expect(again.teams.created).toBe(0);
  });

  test('never touches real rows', async () => {
    const real = await createTeamWithAdmin(ctx, 'U0000AAAA', 'real_admin', '진짜 개발팀');
    await signupAndJoin(ctx, 'U0000BBBB', 'real_member', real.code, real.admin.token);
    const realRows = (table: string, where: string) =>
      ctx.db.prepare(`SELECT * FROM ${table} WHERE ${where}`).all();
    const before = [realRows('users', "slack_id NOT LIKE 'U0SEED%'"), realRows('teams', '1 = 1')];

    seed();

    expect(realRows('users', "slack_id NOT LIKE 'U0SEED%'")).toEqual(before[0]);
    expect(realRows('teams', `id = '${real.team.id}'`)).toEqual(before[1]);
  });

  test.each([
    ['a real account already uses a seed_ login id', 'U0000AAAA', 'seed_admin'],
    ['a real account already uses a reserved 슬랙 id', 'U0SEED0001', 'real_person'],
  ])('refuses when %s, and writes nothing', async (_label, slackId, loginId) => {
    await signupPersonal(ctx, slackId, loginId);
    const before = snapshot();

    expect(() => seed()).toThrow(SeedCollisionError);

    expect(snapshot()).toEqual(before);
  });
});

describe('clearSeed', () => {
  test('restores the exact pre-seed rows, with real data present and untouched', async () => {
    const real = await createTeamWithAdmin(ctx, 'U0000AAAA', 'real_admin', '진짜팀');
    await signupAndJoin(ctx, 'U0000BBBB', 'real_member', real.code, real.admin.token);
    await signupPersonal(ctx, 'U0000CCCC', 'real_free');
    await login('real_free', 'wrong-password');
    const before = snapshot();
    const countsBefore = counts();

    seed();
    // 시드 계정으로 앱을 써서 세션·한도 기록·요청까지 만든다.
    const free = await tokenOf('seed_free');
    await login('seed_free', 'wrong-password');
    await login('SEED_SOLO', 'wrong-password');
    await call(ctx, 'POST', '/teams/join', { token: free, body: { teamCode: 'ZZZZZZ' } });
    dataOf(await call(ctx, 'POST', '/teams/join', { token: free, body: { teamId: real.team.id } }));
    await call(ctx, 'POST', '/auth/verification/request', {
      body: { slackId: 'U0SEED0001', purpose: 'reset' },
    });
    expect(counts()).not.toEqual(countsBefore);

    const cleared = clearSeed(ctx.db);

    expect(counts()).toEqual(countsBefore);
    expect(snapshot()).toEqual(before);
    expect(cleared.users).toBe(buildPlan().users.length);
    expect(cleared.handedOver).toEqual([]);
    expect(teamInvariantViolations(ctx.db)).toEqual([]);
    expect((await login('real_admin', PASSWORD)).status).toBe(200);
    expect((await login('seed_admin')).status).toBe(401);
  });

  test('on an unseeded database it removes nothing', async () => {
    await createTeamWithAdmin(ctx, 'U0000AAAA', 'real_admin', '진짜팀');
    const before = snapshot();

    const cleared = clearSeed(ctx.db);

    expect(cleared).toMatchObject({ users: 0, teams: 0 });
    expect(snapshot()).toEqual(before);
  });

  test('a seed team with a real member is handed to the oldest real member, not deleted', async () => {
    seed();
    const admin = await tokenOf('seed_admin');
    const designTeam = await get<TeamDto>('/teams/mine', admin);
    const join = async (slackId: string, loginId: string) => {
      const session = await signupPersonal(ctx, slackId, loginId);
      dataOf(
        await call(ctx, 'POST', '/teams/join', {
          token: session.token,
          body: { teamId: designTeam.id },
        }),
      );
      dataOf(
        await call(ctx, 'POST', '/teams/mine/requests/approve', {
          token: admin,
          body: { userId: session.user.id },
        }),
      );
      ctx.clock.advance(60_000);
      return session;
    };
    const older = await join('U0000AAAA', 'real_older');
    const newer = await join('U0000BBBB', 'real_newer');

    const cleared = clearSeed(ctx.db);

    expect(cleared.handedOver).toEqual([{ teamName: '디자인팀', newAdminLoginId: 'real_older' }]);
    const team = await get<TeamDto>('/teams/mine', newer.token);
    expect(team.id).toBe(designTeam.id);
    expect(team.members.map((m) => [m.nickname, m.role])).toEqual([
      ['real_older', 'admin'],
      ['real_newer', 'member'],
    ]);
    expect((await get<TeamDto>('/teams/mine', older.token)).joinRequests).toEqual([]);
    expect(Number(ctx.db.prepare("SELECT COUNT(*) AS n FROM users WHERE slack_id LIKE 'U0SEED%'").get()?.['n'])).toBe(0);
    expect(teamInvariantViolations(ctx.db)).toEqual([]);
  });

  test('a real user waiting on a deleted seed team loses that request, and it is reported', async () => {
    seed();
    const real = await signupPersonal(ctx, 'U0000AAAA', 'real_asker');
    const soloTeam = await get<TeamDto>('/teams/mine', await tokenOf('seed_solo'));
    dataOf(
      await call(ctx, 'POST', '/teams/join', { token: real.token, body: { teamId: soloTeam.id } }),
    );

    const cleared = clearSeed(ctx.db);

    expect(cleared.realRequestsRemoved).toBe(1);
    expect(await get<UserDto>('/me', real.token)).toMatchObject({ team: null, pendingJoin: null });
    expect(teamInvariantViolations(ctx.db)).toEqual([]);
  });

  test('look-alike real accounts are left alone', async () => {
    await signupPersonal(ctx, 'U0000AAAA', 'seed_lookalike');
    await signupPersonal(ctx, 'U0SEED9999', 'real_person');
    const before = snapshot();

    clearSeed(ctx.db);

    expect(snapshot()).toEqual(before);
  });

  test('seed → clear → seed works again', () => {
    const first = seed();
    clearSeed(ctx.db);

    const again = seed();

    expect(again).toEqual(first);
    expect(teamInvariantViolations(ctx.db)).toEqual([]);
  });
});

describe('guards', () => {
  const FORCE = { forceLocal: true };
  const NO_FORCE = { forceLocal: false };
  const reasonOf = (result: ReturnType<typeof checkEnvironment>) =>
    result.allowed ? '' : result.reason;

  test('refuses in production, whatever else is set', () => {
    expect(checkEnvironment({ NODE_ENV: 'production' }, NO_FORCE).allowed).toBe(false);
    expect(checkEnvironment({ NODE_ENV: 'production' }, FORCE).allowed).toBe(false);
    expect(
      checkEnvironment({ NODE_ENV: 'production', SLACK_BOT_TOKEN: 'xoxb-x' }, FORCE).allowed,
    ).toBe(false);
    expect(reasonOf(checkEnvironment({ NODE_ENV: 'production' }, FORCE))).toMatch(/production/);
  });

  test('refuses when a 슬랙 token is set, and explains --force-local in one line', () => {
    const result = checkEnvironment({ SLACK_BOT_TOKEN: 'xoxb-real' }, NO_FORCE);

    expect(result.allowed).toBe(false);
    expect(reasonOf(result)).toMatch(/SLACK_BOT_TOKEN/);
    expect(reasonOf(result)).toMatch(/--force-local/);
    expect(reasonOf(result)).not.toContain('\n');
    expect(reasonOf(result)).not.toContain('xoxb-real');
  });

  test('a token plus --force-local is allowed only on a loopback HOST', () => {
    const env = { SLACK_BOT_TOKEN: 'xoxb-real' };

    expect(checkEnvironment(env, FORCE).allowed).toBe(true);
    expect(checkEnvironment({ ...env, HOST: 'localhost' }, FORCE).allowed).toBe(true);
    expect(checkEnvironment({ ...env, HOST: '::1' }, FORCE).allowed).toBe(true);
    expect(checkEnvironment({ ...env, HOST: '0.0.0.0' }, FORCE).allowed).toBe(false);
    expect(checkEnvironment({ ...env, HOST: '10.0.0.5' }, FORCE).allowed).toBe(false);
  });

  test('without a token it runs on loopback only, and a blank token counts as unset', () => {
    expect(checkEnvironment({}, NO_FORCE)).toEqual({
      allowed: true,
      databasePath: './data/deeri.sqlite',
    });
    expect(checkEnvironment({ SLACK_BOT_TOKEN: '  ' }, NO_FORCE).allowed).toBe(true);
    expect(checkEnvironment({ HOST: '0.0.0.0' }, NO_FORCE).allowed).toBe(false);
    expect(checkEnvironment({ HOST: '0.0.0.0' }, FORCE).allowed).toBe(false);
  });

  test('passes DATABASE_PATH through', () => {
    expect(checkEnvironment({ DATABASE_PATH: './x/y.sqlite' }, NO_FORCE)).toEqual({
      allowed: true,
      databasePath: './x/y.sqlite',
    });
  });

  describe('database file', () => {
    let dir = '';
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'deeri-seed-'));
    });
    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    test('a missing file is refused and not created', () => {
      const path = join(dir, 'none.sqlite');

      expect(databaseProblem(path)).toMatch(/npm run dev/);
      expect(existsSync(path)).toBe(false);
    });

    test('a file behind the latest migration is refused', () => {
      const path = join(dir, 'old.sqlite');
      const db = openDatabase(path);
      migrate(db, LATEST_SCHEMA_VERSION - 1);
      db.close();

      expect(databaseProblem(path)).toMatch(/npm run dev/);
    });

    test('a fully migrated file is accepted', () => {
      const path = join(dir, 'ok.sqlite');
      const db = openDatabase(path);
      migrate(db);
      db.close();

      expect(databaseProblem(path)).toBeNull();
    });
  });
});

describe('seed data stays out of the server', () => {
  const sourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)],
    );

  test('nothing under src mentions seed data or imports from scripts', () => {
    const offenders = sourceFiles('src').filter((file) =>
      /seed|scripts\//i.test(readFileSync(file, 'utf8')),
    );

    expect(offenders).toEqual([]);
  });

  test('no start script runs the seed', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };

    expect(scripts['start']).not.toMatch(/seed/);
    expect(scripts['dev']).not.toMatch(/seed/);
    expect(scripts['seed']).toMatch(/scripts\/seed-dev\.ts/);
  });

  test('seeding sends nothing to Slack', () => {
    seed();
    clearSeed(ctx.db);

    expect(ctx.sender.sent).toEqual([]);
    expect(ctx.sender.notifications).toEqual([]);
  });
});
