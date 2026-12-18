import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { AssetListDto, AssetSignatureDto, AssetTeamDto, TeamDto, UserDto } from '@deeri/shared';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db/connection.js';
import { LATEST_SCHEMA_VERSION, migrate } from '../src/db/migrate.js';
import { hashPassword, sha256 } from '../src/lib/crypto.js';
import { FakeSender, seedEndedCollection, teamInvariantViolations } from './helpers/testApp.js';

/** account_type 컬럼이 있던 마지막 스키마 버전 */
const VERSION_WITH_ACCOUNT_TYPE = 2;
/** 발급만 된(관리자 없는) 팀과 created_by_slack_id, users.team_role이 있던 마지막 버전 */
const VERSION_WITH_UNCLAIMED_TEAMS = 3;
/** 가입 요청 테이블이 생기기 직전 버전 */
const VERSION_BEFORE_JOIN_REQUESTS = 4;
const NOW = Date.UTC(2026, 0, 1);
const DAY = 24 * 60 * 60 * 1000;
const CHARACTER = JSON.stringify({ body: 1, hat: 2, face: 0, neck: 1 });
const PASSWORD = 'correct-horse-9';

let dir: string;
let path: string;
const openDbs: Db[] = [];

const open = (): Db => {
  const db = openDatabase(path);
  openDbs.push(db);
  return db;
};
const versionOf = (db: Db) => Number(db.prepare('PRAGMA user_version').get()?.['user_version']);
const columnsOf = (db: Db, table: string) =>
  db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((row) => String(row['name']));
const count = (db: Db, table: string) =>
  db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.['n'];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'deeri-migrate-'));
  path = join(dir, 'deeri.sqlite');
});
afterEach(() => {
  for (const db of openDbs.splice(0)) {
    if (db.isOpen) db.close();
  }
  rmSync(dir, { recursive: true, force: true });
});

function insertSession(db: Db, token: string, userId: string): void {
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(sha256(token), userId, NOW + 30 * DAY, NOW);
}

function insertOldTeam(db: Db, id: string, name: string, code: string, creator: string): void {
  db.prepare(
    'INSERT INTO teams (id, name, code, created_by_slack_id, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, name, code, creator, NOW);
}

/** 버전 2: account_type 컬럼이 있는 DB 파일 */
async function seedVersion2(): Promise<void> {
  const db = open();
  migrate(db, VERSION_WITH_ACCOUNT_TYPE);
  const passwordHash = await hashPassword(PASSWORD);
  insertOldTeam(db, 'team-1', '디자인팀', 'ABCDEF', 'U0000AAAA');
  const insertUser = db.prepare(
    `INSERT INTO users (id, login_id, login_id_lower, slack_id, password_hash, account_type,
                        character, team_id, team_role, joined_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertUser.run(
    'user-admin', 'Team_Admin', 'team_admin', 'U0000AAAA', passwordHash, 'team',
    CHARACTER, 'team-1', 'admin', NOW, NOW,
  );
  insertUser.run(
    'user-solo', 'solo_user', 'solo_user', 'U0000BBBB', passwordHash, 'personal',
    CHARACTER, null, null, null, NOW,
  );
  insertSession(db, 'admin-session-token', 'user-admin');
  insertSession(db, 'solo-session-token', 'user-solo');
  db.close();
}

/** 버전 3: 관리자·멤버가 있는 팀 하나, 발급만 된 팀 둘(하나는 가입 전인 사람의 것), 팀 없는 사용자 */
async function seedVersion3(): Promise<void> {
  const db = open();
  migrate(db, VERSION_WITH_UNCLAIMED_TEAMS);
  const passwordHash = await hashPassword(PASSWORD);
  insertOldTeam(db, 'team-1', '디자인팀', 'ABCDEF', 'U0000AAAA');
  insertOldTeam(db, 'team-unclaimed', '발급만된팀', 'GHJKLM', 'U0000CCCC');
  insertOldTeam(db, 'team-orphan', '가입전발급팀', 'NPQRST', 'U0000ZZZZ');
  const insertUser = db.prepare(
    `INSERT INTO users (id, login_id, login_id_lower, slack_id, password_hash,
                        character, team_id, team_role, joined_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertUser.run(
    'user-admin', 'Team_Admin', 'team_admin', 'U0000AAAA', passwordHash,
    CHARACTER, 'team-1', 'admin', NOW, NOW,
  );
  insertUser.run(
    'user-member', 'team_member', 'team_member', 'U0000BBBB', passwordHash,
    CHARACTER, 'team-1', 'member', NOW + 1000, NOW,
  );
  insertUser.run(
    'user-solo', 'solo_user', 'solo_user', 'U0000CCCC', passwordHash,
    CHARACTER, null, null, null, NOW,
  );
  insertSession(db, 'admin-session-token', 'user-admin');
  insertSession(db, 'member-session-token', 'user-member');
  insertSession(db, 'solo-session-token', 'user-solo');
  db.close();
}

/** 버전 4: 관리자·멤버가 있는 팀, 혼자인 관리자의 팀, 팀 없는 사용자 */
async function seedVersion4(): Promise<void> {
  const db = open();
  migrate(db, VERSION_BEFORE_JOIN_REQUESTS);
  const passwordHash = await hashPassword(PASSWORD);
  const insertUser = db.prepare(
    `INSERT INTO users (id, login_id, login_id_lower, slack_id, password_hash, character, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const people = [
    ['user-admin', 'Team_Admin', 'U0000AAAA'],
    ['user-member', 'team_member', 'U0000BBBB'],
    ['user-solo', 'solo_user', 'U0000CCCC'],
    ['user-loner', 'lone_admin', 'U0000DDDD'],
  ] as const;
  for (const [id, loginId, slackId] of people) {
    insertUser.run(id, loginId, loginId.toLowerCase(), slackId, passwordHash, CHARACTER, NOW);
    insertSession(db, `${id}-token`, id);
  }
  const insertTeam = db.prepare(
    'INSERT INTO teams (id, name, code, admin_user_id, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  insertTeam.run('team-1', '디자인팀', 'ABCDEF', 'user-admin', NOW);
  insertTeam.run('team-2', '혼자팀', 'GHJKLM', 'user-loner', NOW);
  const join = db.prepare('UPDATE users SET team_id = ?, joined_at = ? WHERE id = ?');
  join.run('team-1', NOW, 'user-admin');
  join.run('team-1', NOW + 1000, 'user-member');
  join.run('team-2', NOW, 'user-loner');
  db.close();
}

async function appOn(db: Db) {
  const app = await buildApp({
    db,
    sender: new FakeSender(),
    clock: () => NOW + DAY,
    logger: false,
    rateLimit: false,
  });
  const as = (token: string) => ({ authorization: `Bearer ${token}` });
  return { app, as };
}

describe('migrate', () => {
  test('a fresh database ends at the latest version and migrating again is a no-op', () => {
    const db = open();

    migrate(db);
    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(columnsOf(db, 'users')).not.toContain('account_type');
    expect(columnsOf(db, 'teams')).not.toContain('created_by_slack_id');
  });

  test('upgrades a version-2 file (account_type) through every later step and keeps its rows', async () => {
    await seedVersion2();
    const db = open();
    expect(versionOf(db)).toBe(VERSION_WITH_ACCOUNT_TYPE);
    expect(columnsOf(db, 'users')).toContain('account_type');

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(columnsOf(db, 'users')).not.toContain('account_type');
    const users = db.prepare('SELECT * FROM users ORDER BY id').all();
    expect(users.map((u) => [u['id'], u['login_id'], u['slack_id'], u['team_id'], u['joined_at']]))
      .toEqual([
        ['user-admin', 'Team_Admin', 'U0000AAAA', 'team-1', NOW],
        ['user-solo', 'solo_user', 'U0000BBBB', null, null],
      ]);
    expect(users[0]?.['character']).toBe(CHARACTER);
    expect(db.prepare('SELECT admin_user_id FROM teams').all()).toEqual([
      { admin_user_id: 'user-admin' },
    ]);
    // users 테이블을 다시 만들어도 세션이 CASCADE로 지워지면 안 된다.
    expect(count(db, 'sessions')).toBe(2);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  test('upgrades a version-3 file: unclaimed teams are removed, claimed teams keep their admin', async () => {
    await seedVersion3();
    const db = open();
    expect(versionOf(db)).toBe(VERSION_WITH_UNCLAIMED_TEAMS);
    expect(count(db, 'teams')).toBe(3);

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(columnsOf(db, 'teams')).not.toContain('created_by_slack_id');
    expect(columnsOf(db, 'users')).not.toContain('team_role');
    expect(db.prepare('SELECT id, name, code, admin_user_id, created_at FROM teams').all()).toEqual([
      { id: 'team-1', name: '디자인팀', code: 'ABCDEF', admin_user_id: 'user-admin', created_at: NOW },
    ]);
    const users = db.prepare('SELECT id, team_id, joined_at FROM users ORDER BY id').all();
    expect(users).toEqual([
      { id: 'user-admin', team_id: 'team-1', joined_at: NOW },
      { id: 'user-member', team_id: 'team-1', joined_at: NOW + 1000 },
      { id: 'user-solo', team_id: null, joined_at: null },
    ]);
    expect(count(db, 'sessions')).toBe(3);
    expect(db.prepare('PRAGMA foreign_keys').get()?.['foreign_keys']).toBe(1);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  test('the upgraded schema cannot hold a team without an admin', async () => {
    await seedVersion3();
    const db = open();
    migrate(db);
    const insertTeam = (id: string, code: string, adminUserId: string | null) =>
      db
        .prepare(
          `INSERT INTO teams (id, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id,
                              parking_manager_user_id, weekly_report_manager_user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, '새팀', code, adminUserId, adminUserId, adminUserId, adminUserId, adminUserId, NOW);

    expect(() => insertTeam('t2', 'UVWXYZ', null)).toThrow(/NOT NULL/);
    expect(() => insertTeam('t3', 'UVWXYZ', 'nobody')).toThrow(/FOREIGN KEY/);
    expect(() => insertTeam('t4', 'UVWXYZ', 'user-admin')).toThrow(/UNIQUE/);
    expect(() => insertTeam('t5', 'ABCDEF', 'user-solo')).toThrow(/UNIQUE/);
    expect(() =>
      db.prepare(`UPDATE teams SET admin_user_id = NULL WHERE id = 'team-1'`).run(),
    ).toThrow(/NOT NULL/);
    expect(() => insertTeam('t6', 'UVWXYZ', 'user-solo')).not.toThrow();
  });

  test('the upgraded database still enforces the user and session constraints', async () => {
    await seedVersion3();
    const db = open();
    migrate(db);
    const insertUser = (id: string, loginId: string, slackId: string) =>
      db
        .prepare(
          `INSERT INTO users (id, login_id, login_id_lower, slack_id, password_hash, character, created_at)
           VALUES (?, ?, ?, ?, 'x', ?, ?)`,
        )
        .run(id, loginId, loginId, slackId, CHARACTER, NOW);

    expect(() => insertUser('u4', 'team_admin', 'U0000DDDD')).toThrow(/UNIQUE/);
    expect(() => insertUser('u5', 'dup_slack', 'U0000AAAA')).toThrow(/UNIQUE/);
    expect(() =>
      db.prepare(`UPDATE users SET joined_at = NULL WHERE id = 'user-member'`).run(),
    ).toThrow(/CHECK/);
    expect(() =>
      db.prepare(`UPDATE users SET team_id = 'no-such-team' WHERE id = 'user-member'`).run(),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      db
        .prepare(
          `INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ('h', 'nobody', 1, 1)`,
        )
        .run(),
    ).toThrow(/FOREIGN KEY/);
    expect(() => insertUser('u6', 'new_user', 'U0000EEEE')).not.toThrow();
  });

  test('the app works on an upgraded version-3 database', async () => {
    await seedVersion3();
    const db = open();
    migrate(db);
    const { app, as } = await appOn(db);
    const post = (url: string, token: string, payload: object) =>
      app.inject({ method: 'POST', url, headers: as(token), payload });

    const admin = await app.inject({ method: 'GET', url: '/me', headers: as('admin-session-token') });
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { loginId: 'solo_user', password: PASSWORD },
    });
    const goneCode = await post('/teams/join', 'solo-session-token', { teamId: 'team-2' });
    const joined = await post('/teams/join', 'solo-session-token', { teamId: 'team-1' });
    const approved = await post('/teams/mine/requests/approve', 'admin-session-token', {
      userId: 'user-solo',
    });
    const transferred = await post('/teams/mine/transfer', 'admin-session-token', {
      userId: 'user-member',
    });
    await app.close();

    expect((admin.json() as { data: UserDto }).data).toEqual({
      id: 'user-admin',
      loginId: 'Team_Admin',
      nickname: 'Team_Admin',
      name: null,
      slackId: 'U0000AAAA',
      character: JSON.parse(CHARACTER),
      team: { id: 'team-1', department: '', name: '디자인팀', code: 'ABCDEF', role: 'admin', welfareManager: true, assetManager: true, parkingManager: true, weeklyReportManager: true },
      pendingJoin: null,
      operator: false,
    });
    expect(login.statusCode).toBe(200);
    expect(goneCode.statusCode).toBe(404);
    expect(joined.statusCode).toBe(200);
    expect(approved.statusCode).toBe(200);
    expect(
      (transferred.json() as { data: TeamDto }).data.members.map((m) => [m.id, m.role]),
    ).toEqual([
      ['user-member', 'admin'],
      ['user-admin', 'member'],
      ['user-solo', 'member'],
    ]);
  });

  test('upgrades a version-4 file: adds join requests and keeps teams, members and sessions', async () => {
    await seedVersion4();
    const db = open();
    expect(versionOf(db)).toBe(VERSION_BEFORE_JOIN_REQUESTS);

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(count(db, 'team_join_requests')).toBe(0);
    expect(count(db, 'team_code_failures')).toBe(0);
    expect(count(db, 'login_failures')).toBe(0);
    expect(db.prepare('SELECT id, admin_user_id FROM teams ORDER BY id').all()).toEqual([
      { id: 'team-1', admin_user_id: 'user-admin' },
      { id: 'team-2', admin_user_id: 'user-loner' },
    ]);
    expect(db.prepare('SELECT id, team_id FROM users ORDER BY id').all()).toEqual([
      { id: 'user-admin', team_id: 'team-1' },
      { id: 'user-loner', team_id: 'team-2' },
      { id: 'user-member', team_id: 'team-1' },
      { id: 'user-solo', team_id: null },
    ]);
    expect(count(db, 'sessions')).toBe(4);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  test('the join-requests table enforces one request per user and valid references', async () => {
    await seedVersion4();
    const db = open();
    migrate(db);
    const insert = (userId: string, teamId: string) =>
      db
        .prepare('INSERT INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)')
        .run(userId, teamId, NOW);

    expect(() => insert('user-solo', 'team-1')).not.toThrow();
    expect(() => insert('user-solo', 'team-2')).toThrow(/UNIQUE|PRIMARY/);
    expect(() => insert('nobody', 'team-1')).toThrow(/FOREIGN KEY/);
    expect(() => insert('user-member', 'no-such-team')).toThrow(/FOREIGN KEY/);
  });

  test('the app works on an upgraded version-4 database: request, approve, leave, delete team', async () => {
    await seedVersion4();
    const db = open();
    migrate(db);
    const { app, as } = await appOn(db);
    const post = (url: string, user: string, payload: object = {}) =>
      app.inject({ method: 'POST', url, headers: as(`${user}-token`), payload });
    const data = <T>(res: { json: () => unknown }) => (res.json() as { data: T }).data;

    const requested = await post('/teams/join', 'user-solo', { teamId: 'team-1' });
    const approved = await post('/teams/mine/requests/approve', 'user-admin', { userId: 'user-solo' });
    const memberLeft = await post('/teams/mine/leave', 'user-member');
    const lonerLeft = await post('/teams/mine/leave', 'user-loner');
    await app.close();

    expect(data<UserDto>(requested).pendingJoin).toMatchObject({ teamId: 'team-1' });
    expect(data<TeamDto>(approved).members.map((m) => [m.id, m.role])).toEqual([
      ['user-admin', 'admin'],
      ['user-member', 'member'],
      ['user-solo', 'member'],
    ]);
    expect(data<UserDto>(memberLeft).team).toBeNull();
    expect(lonerLeft.statusCode).toBe(200);
    expect(db.prepare('SELECT id FROM teams').all()).toEqual([{ id: 'team-1' }]);
    expect(teamInvariantViolations(db)).toEqual([]);
  });

  test('adding welfare managers: every existing team gets its admin, and the column is enforced', async () => {
    const VERSION_BEFORE_WELFARE = 9;
    await seedVersion4();
    const db = open();
    migrate(db, VERSION_BEFORE_WELFARE);
    db.prepare('INSERT INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)').run(
      'user-solo',
      'team-1',
      NOW,
    );

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(LATEST_SCHEMA_VERSION).toBe(38);
    expect(
      db.prepare('SELECT id, admin_user_id, welfare_manager_user_id FROM teams ORDER BY id').all(),
    ).toEqual([
      { id: 'team-1', admin_user_id: 'user-admin', welfare_manager_user_id: 'user-admin' },
      { id: 'team-2', admin_user_id: 'user-loner', welfare_manager_user_id: 'user-loner' },
    ]);
    // 테이블을 다시 만들었어도 팀을 가리키던 행(멤버, 가입 요청, 세션)은 그대로다.
    expect(db.prepare('SELECT id, team_id FROM users ORDER BY id').all()).toEqual([
      { id: 'user-admin', team_id: 'team-1' },
      { id: 'user-loner', team_id: 'team-2' },
      { id: 'user-member', team_id: 'team-1' },
      { id: 'user-solo', team_id: null },
    ]);
    expect(count(db, 'team_join_requests')).toBe(1);
    expect(count(db, 'sessions')).toBe(4);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);
    expect(() =>
      db.prepare(`UPDATE teams SET welfare_manager_user_id = NULL WHERE id = 'team-1'`).run(),
    ).toThrow(/NOT NULL/);
    expect(() =>
      db.prepare(`UPDATE teams SET welfare_manager_user_id = 'nobody' WHERE id = 'team-1'`).run(),
    ).toThrow(/FOREIGN KEY/);
    // 팀을 지우면 그 팀의 가입 요청도 여전히 함께 지워진다(다시 만든 테이블을 제대로 가리킨다).
    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE team_id = 'team-1'`).run();
    db.prepare(`DELETE FROM teams WHERE id = 'team-1'`).run();
    expect(count(db, 'team_join_requests')).toBe(0);
  });

  test('the welfare tables hang off users and teams and disappear with them', async () => {
    await seedVersion4();
    const db = open();
    migrate(db);
    db.prepare(
      `INSERT INTO welfare_accounts (user_id, team_id, login_id_masked, card_suffix, verified_at, first_verified_at)
       VALUES ('user-loner', 'team-2', 'wo***', '1234', ?, ?)`,
    ).run(NOW, NOW);
    db.prepare(
      `INSERT INTO welfare_transactions (user_id, team_id, approval_no, date, merchant, amount, first_seen_at)
       VALUES ('user-loner', 'team-2', 'A1', '2026-01-01', '가게', 1000, ?)`,
    ).run(NOW);
    db.prepare(`INSERT INTO welfare_team_credits VALUES ('team-2', '2026-01', 1000)`).run();
    db.prepare(
      `INSERT INTO welfare_month_state (user_id, team_id, month, collected_at) VALUES ('user-loner', 'team-2', '2026-01', ?)`,
    ).run(NOW);
    db.prepare(`INSERT INTO welfare_login_failures VALUES ('user-loner', 2, ?)`).run(NOW);

    expect(() =>
      db.prepare(`INSERT INTO welfare_alarms (user_id, team_id) VALUES ('nobody', 'team-1')`).run(),
    ).toThrow(/FOREIGN KEY/);
    expect(() => db.prepare(`INSERT INTO welfare_login_failures VALUES ('nobody', 1, 1)`).run()).toThrow(
      /FOREIGN KEY/,
    );

    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE id = 'user-loner'`).run();
    db.prepare(`DELETE FROM teams WHERE id = 'team-2'`).run();

    for (const table of ['welfare_accounts', 'welfare_transactions', 'welfare_team_credits', 'welfare_month_state']) {
      expect(count(db, table)).toBe(0);
    }
    // 연속 로그인 실패는 팀이 아니라 사람에 걸려 있다. 사람이 없어져야 지워진다.
    expect(count(db, 'welfare_login_failures')).toBe(1);
    db.prepare(`DELETE FROM sessions WHERE user_id = 'user-loner'`).run();
    db.prepare(`DELETE FROM users WHERE id = 'user-loner'`).run();
    expect(count(db, 'welfare_login_failures')).toBe(0);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  test('moving collection to the PCs: stored card logins, workers and attempt logs are dropped; history stays', async () => {
    const VERSION_WITH_SERVER_COLLECTION = 11;
    await seedVersion4();
    const db = open();
    migrate(db, VERSION_WITH_SERVER_COLLECTION);
    db.prepare(
      `INSERT INTO welfare_accounts (user_id, team_id, login_id_enc, password_enc, card_suffix, verified_at)
       VALUES ('user-member', 'team-1', 'v1:aaa:bbb:LOGINSECRET', 'v1:aaa:bbb:PASSWORDSECRET', '5678', 1234)`,
    ).run();
    db.prepare(
      `INSERT INTO welfare_transactions (user_id, team_id, approval_no, date, merchant, amount, first_seen_at)
       VALUES ('user-member', 'team-1', 'A1', '2026-01-01', '가게', 1000, 1)`,
    ).run();
    db.prepare(
      `INSERT INTO welfare_collect_state (user_id, team_id, last_collected_at, last_error, first_pending)
       VALUES ('user-member', 'team-1', 777, 'WORKER_UNAVAILABLE', 0)`,
    ).run();
    db.prepare(
      `INSERT INTO welfare_captures (user_id, team_id, month, file_path, width, height, created_at)
       VALUES ('user-member', 'team-1', '2025-12', 'team-1/user-member/2025-12.png', 10, 10, 1)`,
    ).run();
    db.prepare(
      `INSERT INTO welfare_prev_balances VALUES ('user-member', 'team-1', '2026-01', 5000, 'user-admin', 1)`,
    ).run();
    db.prepare(`INSERT INTO welfare_alarms VALUES ('user-member', 'team-1', 1, 0, 1)`).run();
    db.prepare(`INSERT INTO welfare_team_credits VALUES ('team-1', '2026-01', 250000)`).run();
    db.prepare(`INSERT INTO welfare_workers VALUES ('team-1', 8800)`).run();
    db.prepare(`INSERT INTO welfare_verify_failures VALUES ('user-member', 5)`).run();
    db.prepare(
      `INSERT INTO welfare_team_slack VALUES ('team-1', 'v1:aaa:bbb:TOKENSECRET', '9f3a', 'bot', 'ws', 1, NULL)`,
    ).run();

    migrate(db, 12);

    expect(versionOf(db)).toBe(12);
    const tables = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'welfare_%' ORDER BY name`)
      .all()
      .map((row) => row['name']);
    expect(tables).toEqual([
      'welfare_accounts',
      'welfare_alarms',
      'welfare_captures',
      'welfare_collect_state',
      'welfare_job_runs',
      'welfare_login_failures',
      'welfare_month_state',
      'welfare_prev_balances',
      'welfare_team_credits',
      'welfare_team_slack',
      'welfare_transactions',
    ]);
    // 계정은 남되 아이디는 가려진 자리 표시뿐이고, 암호문은 어디에도 없다.
    expect(db.prepare('SELECT * FROM welfare_accounts').all()).toEqual([
      {
        user_id: 'user-member',
        team_id: 'team-1',
        login_id_masked: '**',
        card_suffix: '5678',
        verified_at: 1234,
        first_verified_at: 1234,
      },
    ]);
    expect(db.prepare('SELECT * FROM welfare_collect_state').all()).toEqual([
      { user_id: 'user-member', team_id: 'team-1', last_collected_at: 777, last_error: null, last_error_at: null },
    ]);
    const everything = tables
      .flatMap((table) => db.prepare(`SELECT * FROM ${String(table)}`).all())
      .map((row) => JSON.stringify(row))
      .join('\n');
    expect(everything).not.toMatch(/SECRET/);
    // 다시 등록해야 하는 팀 슬랙 토큰은 지워졌고, 나머지 기록은 그대로다.
    expect(count(db, 'welfare_team_slack')).toBe(0);
    expect(count(db, 'welfare_transactions')).toBe(1);
    expect(count(db, 'welfare_captures')).toBe(1);
    expect(db.prepare('SELECT amount FROM welfare_prev_balances').get()).toEqual({ amount: 5000 });
    expect(db.prepare('SELECT briefing, capture FROM welfare_alarms').get()).toEqual({ briefing: 1, capture: 1 });
    expect(db.prepare('SELECT amount FROM welfare_team_credits').get()).toEqual({ amount: 250000 });
    expect(
      db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'welfare_accounts_team'`).get(),
    ).toBeDefined();
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);
    // 다시 만든 테이블도 사람·팀에 걸려 있다.
    expect(() =>
      db
        .prepare(`INSERT INTO welfare_accounts VALUES ('nobody', 'team-1', 'ab*', '1111', 1, 1)`)
        .run(),
    ).toThrow(/FOREIGN KEY/);
    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE team_id = 'team-1'`).run();
    db.prepare(`DELETE FROM teams WHERE id = 'team-1'`).run();
    expect(count(db, 'welfare_accounts')).toBe(0);
    expect(count(db, 'welfare_collect_state')).toBe(0);
  });

  test('real names, departments and full card numbers: existing rows keep working with empty values', async () => {
    const VERSION_BEFORE = 12;
    await seedVersion4();
    const db = open();
    migrate(db, VERSION_BEFORE);
    db.prepare(
      `INSERT INTO welfare_accounts (user_id, team_id, login_id_masked, card_suffix, verified_at, first_verified_at)
       VALUES ('user-member', 'team-1', 'wo***', '5678', 1234, 1000)`,
    ).run();
    db.prepare(
      `INSERT INTO welfare_transactions (user_id, team_id, approval_no, date, merchant, amount, first_seen_at)
       VALUES ('user-member', 'team-1', 'A1', '2026-01-01', '가게', 1000, 1)`,
    ).run();
    const usersBefore = db.prepare('SELECT id, login_id, nickname, team_id FROM users ORDER BY id').all();
    const teamsBefore = db.prepare('SELECT id, name, code, admin_user_id FROM teams ORDER BY id').all();

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(db.prepare('SELECT id, login_id, nickname, team_id FROM users ORDER BY id').all()).toEqual(usersBefore);
    expect(db.prepare('SELECT id, name, code, admin_user_id FROM teams ORDER BY id').all()).toEqual(teamsBefore);
    expect(usersBefore.length).toBeGreaterThan(0);
    expect(db.prepare('SELECT DISTINCT name FROM users').all()).toEqual([{ name: null }]);
    expect(db.prepare('SELECT DISTINCT department FROM teams').all()).toEqual([{ department: '' }]);
    expect(db.prepare('SELECT * FROM welfare_accounts').all()).toEqual([
      {
        user_id: 'user-member',
        team_id: 'team-1',
        login_id_masked: 'wo***',
        card_suffix: '5678',
        verified_at: 1234,
        first_verified_at: 1000,
        card_number_enc: null,
      },
    ]);
    expect(count(db, 'welfare_transactions')).toBe(1);
    // 부서명은 비울 수는 있어도 NULL일 수는 없다. 새 값은 그대로 들어간다.
    expect(() => db.prepare(`UPDATE teams SET department = NULL`).run()).toThrow(/NOT NULL/);
    db.prepare(`UPDATE teams SET department = '연구소' WHERE id = 'team-1'`).run();
    db.prepare(`UPDATE users SET name = '홍길동' WHERE id = 'user-member'`).run();
    db.prepare(`UPDATE welfare_accounts SET card_number_enc = 'v2:a:b:c'`).run();
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);
  });

  test('adding team assets: every existing team gets its admin as asset manager; other roles and rows stay', async () => {
    const VERSION_BEFORE_ASSETS = 13;
    await seedVersion4();
    const db = open();
    migrate(db, VERSION_BEFORE_ASSETS);
    // 복후비 관리자가 팀 관리자와 다른 팀, 부서명이 있는 팀, 팀에 걸린 행들
    db.prepare(`UPDATE teams SET welfare_manager_user_id = 'user-member', department = '연구소' WHERE id = 'team-1'`).run();
    db.prepare('INSERT INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)').run(
      'user-solo',
      'team-1',
      NOW,
    );
    db.prepare(
      `INSERT INTO welfare_team_slack (team_id, token_enc, token_tail, bot_name, workspace, verified_at)
       VALUES ('team-1', 'v2:a:b:c', 'tail', 'bot', 'ws', 1)`,
    ).run();
    const usersBefore = db.prepare('SELECT * FROM users ORDER BY id').all();

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(db.prepare('SELECT * FROM teams ORDER BY id').all()).toEqual([
      {
        id: 'team-1',
        name: '디자인팀',
        code: 'ABCDEF',
        admin_user_id: 'user-admin',
        welfare_manager_user_id: 'user-member',
        asset_manager_user_id: 'user-admin',
        parking_manager_user_id: 'user-admin',
        weekly_report_manager_user_id: 'user-admin',
        created_at: expect.any(Number),
        department: '연구소',
      },
      expect.objectContaining({
        id: 'team-2',
        admin_user_id: 'user-loner',
        welfare_manager_user_id: 'user-loner',
        asset_manager_user_id: 'user-loner',
        department: '',
      }),
    ]);
    // 테이블을 다시 만들었어도 팀을 가리키던 행은 그대로다.
    expect(db.prepare('SELECT * FROM users ORDER BY id').all()).toEqual(usersBefore);
    expect(count(db, 'team_join_requests')).toBe(1);
    expect(count(db, 'sessions')).toBe(4);
    expect(count(db, 'welfare_team_slack')).toBe(1);
    // 자산 쪽 표는 비어 있고, 복후비 토큰이 자산 토큰으로 넘어오지 않는다.
    for (const table of [
      'asset_options',
      'asset_items',
      'asset_collections',
      'asset_submissions',
      'asset_team_slack',
    ]) {
      expect([table, count(db, table)]).toEqual([table, 0]);
    }
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);
    expect(() => db.prepare(`UPDATE teams SET asset_manager_user_id = NULL WHERE id = 'team-1'`).run()).toThrow(
      /NOT NULL/,
    );
    expect(() => db.prepare(`UPDATE teams SET asset_manager_user_id = 'nobody' WHERE id = 'team-1'`).run()).toThrow(
      /FOREIGN KEY/,
    );
    expect(() => db.prepare(`UPDATE teams SET department = NULL WHERE id = 'team-1'`).run()).toThrow(/NOT NULL/);
    expect(() =>
      db
        .prepare(
          `INSERT INTO asset_items (id, team_id, owner_user_id, category, asset_code, purpose, note, created_at)
           VALUES ('a1', 'team-1', 'nobody', 'c', 'x', 'p', '', 1)`,
        )
        .run(),
    ).toThrow(/FOREIGN KEY/);

    // 옮긴 DB로 서버가 뜨고, 기존 팀의 관리자가 자산 관리자로 보인다.
    const { app, as } = await appOn(db);
    const me = await app.inject({ method: 'GET', url: '/me', headers: as('user-admin-token') });
    const overview = await app.inject({ method: 'GET', url: '/assets/overview', headers: as('user-admin-token') });
    await app.close();
    expect((me.json() as { data: UserDto }).data.team).toMatchObject({
      role: 'admin',
      welfareManager: false,
      assetManager: true,
      department: '연구소',
    });
    expect(overview.json()).toMatchObject({ data: { isManager: true, collection: null } });

    // 다시 만든 teams를 새 표들이 제대로 가리킨다: 팀을 지우면 함께 지워진다.
    db.prepare(
      `INSERT INTO asset_items (id, team_id, owner_user_id, category, asset_code, purpose, note, created_at)
       VALUES ('a1', 'team-2', NULL, 'c', 'x', 'p', '', 1)`,
    ).run();
    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE team_id = 'team-2'`).run();
    db.prepare(`DELETE FROM teams WHERE id = 'team-2'`).run();
    expect(count(db, 'asset_items')).toBe(0);
  });

  test('lighter team assets: reissues become assets, statuses are mapped and the edit-request columns go away', async () => {
    const VERSION_BEFORE_LIGHT_ASSETS = 14;
    await seedVersion4();
    const db = open();
    migrate(db, VERSION_BEFORE_LIGHT_ASSETS);
    const insertItem = db.prepare(
      `INSERT INTO asset_items (id, team_id, owner_user_id, category, asset_code, purpose, note, created_at)
       VALUES (?, ?, ?, ?, ?, '사무용', ?, ?)`,
    );
    insertItem.run('item-1', 'team-1', 'user-member', '노트북', 'WNB-1', '창가', NOW + 1);
    insertItem.run('item-2', 'team-1', null, '서버', 'SRV-1', '', NOW + 3);
    const insertReissue = db.prepare(
      `INSERT INTO asset_reissues (id, team_id, owner_user_id, category, asset_code, request, serial, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertReissue.run('reissue-1', 'team-1', 'user-member', '모니터', '', '스티커 훼손', 'SN-1', NOW + 2);
    insertReissue.run('reissue-2', 'team-1', null, 'GPU 서버', 'OLD-9', '', '', NOW + 4);
    insertReissue.run('reissue-3', 'team-2', 'user-loner', '모니터', '', '', 'SN-3', NOW + 5);
    const strokes = JSON.stringify([[{ x: 0.1, y: 0.2 }]]);
    db.prepare(`INSERT INTO asset_collections (id, team_id, requested_at) VALUES ('col-1', 'team-1', ?)`).run(NOW);
    db.prepare(`INSERT INTO asset_collections (id, team_id, requested_at) VALUES ('col-2', 'team-2', ?)`).run(NOW);
    const insertSubmission = db.prepare(
      `INSERT INTO asset_submissions
         (collection_id, user_id, team_id, submitted_at, reopened, edit_requested, strokes, signed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // 제출하고 수정을 요청해 둔 사람 / 수정을 허용받아 고치던 사람(직전 서명이 남아 있다) / 제출 전인 사람
    insertSubmission.run('col-1', 'user-admin', 'team-1', NOW + 10, 0, 1, strokes, NOW + 10);
    insertSubmission.run('col-1', 'user-member', 'team-1', null, 1, 0, strokes, NOW + 20);
    insertSubmission.run('col-2', 'user-loner', 'team-2', null, 0, 0, null, null);

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name LIKE 'asset_reissues%'`).all()).toEqual([]);
    expect(
      db
        .prepare(
          `SELECT id, team_id, owner_user_id, category, asset_code, purpose, note, reissue, serial, request, created_at
           FROM asset_items ORDER BY created_at`,
        )
        .all(),
    ).toEqual([
      { id: 'item-1', team_id: 'team-1', owner_user_id: 'user-member', category: '노트북', asset_code: 'WNB-1', purpose: '사무용', note: '창가', reissue: 0, serial: '', request: '', created_at: NOW + 1 },
      { id: 'reissue-1', team_id: 'team-1', owner_user_id: 'user-member', category: '모니터', asset_code: '', purpose: '', note: '', reissue: 1, serial: 'SN-1', request: '스티커 훼손', created_at: NOW + 2 },
      { id: 'item-2', team_id: 'team-1', owner_user_id: null, category: '서버', asset_code: 'SRV-1', purpose: '사무용', note: '', reissue: 0, serial: '', request: '', created_at: NOW + 3 },
      { id: 'reissue-2', team_id: 'team-1', owner_user_id: null, category: 'GPU 서버', asset_code: 'OLD-9', purpose: '', note: '', reissue: 1, serial: '', request: '', created_at: NOW + 4 },
      { id: 'reissue-3', team_id: 'team-2', owner_user_id: 'user-loner', category: '모니터', asset_code: '', purpose: '', note: '', reissue: 1, serial: 'SN-3', request: '', created_at: NOW + 5 },
    ]);
    expect(columnsOf(db, 'asset_submissions')).not.toContain('edit_requested');
    expect(
      db
        .prepare('SELECT collection_id, user_id, team_id, confirmed_at, strokes FROM asset_submissions ORDER BY user_id')
        .all(),
    ).toEqual([
      { collection_id: 'col-1', user_id: 'user-admin', team_id: 'team-1', confirmed_at: NOW + 10, strokes },
      { collection_id: 'col-2', user_id: 'user-loner', team_id: 'team-2', confirmed_at: null, strokes: null },
      { collection_id: 'col-1', user_id: 'user-member', team_id: 'team-1', confirmed_at: null, strokes: null },
    ]);
    expect(count(db, 'asset_collections')).toBe(2);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);

    // 옮긴 DB로 서버가 뜬다. 재발급이던 줄은 용도가 빈 자산으로 보이고 관리대장도 만들어진다.
    const { app, as } = await appOn(db);
    const mine = await app.inject({ method: 'GET', url: '/assets/mine', headers: as('user-member-token') });
    const view = await app.inject({ method: 'GET', url: '/assets/admin/team', headers: as('user-admin-token') });
    seedEndedCollection(db, NOW + DAY, 'team-2', 'asset');
    const soloLedger = await app.inject({ method: 'GET', url: '/assets/admin/ledger', headers: as('user-loner-token') });
    // 다시 만든 표가 취합과 사용자를 제대로 가리킨다.
    db.prepare(`DELETE FROM asset_collections WHERE id = 'col-2'`).run();
    await app.close();
    expect((mine.json() as { data: AssetListDto }).data.assets).toEqual([
      expect.objectContaining({ id: 'item-1', assetCode: 'WNB-1', purpose: '사무용', reissue: false, serial: '', request: '' }),
      expect.objectContaining({ id: 'reissue-1', assetCode: '', purpose: '', note: '', reissue: true, serial: 'SN-1', request: '스티커 훼손' }),
    ]);
    const team = (view.json() as { data: AssetTeamDto }).data;
    expect(team.members.map((m) => [m.userId, m.status, m.confirmedAt, m.assetCount, m.sharedCount])).toEqual([
      ['user-admin', 'confirmed', new Date(NOW + 10).toISOString(), 2, 2],
      ['user-member', 'pending', null, 2, 0],
    ]);
    expect(team.counts).toEqual({ assets: 4, reissues: 2 });
    expect(soloLedger.json()).toMatchObject({ success: true });
    expect(count(db, 'asset_submissions')).toBe(2);
    expect(() =>
      db.prepare(`INSERT INTO asset_submissions (collection_id, user_id, team_id) VALUES ('col-1', 'nobody', 'team-1')`).run(),
    ).toThrow(/FOREIGN KEY/);
  });

  test('keeping the signed list: existing signatures stay and have no list (null)', async () => {
    const VERSION_BEFORE_SIGNED_LISTS = 16;
    await seedVersion4();
    const db = open();
    migrate(db, VERSION_BEFORE_SIGNED_LISTS);
    const strokes = JSON.stringify([[{ x: 0.1, y: 0.2 }]]);
    db.prepare(`INSERT INTO asset_collections (id, team_id, requested_at) VALUES ('col-1', 'team-1', ?)`).run(NOW);
    const insert = db.prepare(
      `INSERT INTO asset_submissions (collection_id, user_id, team_id, confirmed_at, strokes) VALUES ('col-1', ?, 'team-1', ?, ?)`,
    );
    insert.run('user-admin', NOW + 10, strokes);
    insert.run('user-member', null, null);

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(columnsOf(db, 'asset_submissions')).toEqual([
      'collection_id',
      'user_id',
      'team_id',
      'confirmed_at',
      'strokes',
      'assets',
    ]);
    expect(db.prepare('SELECT * FROM asset_submissions ORDER BY user_id').all()).toEqual([
      { collection_id: 'col-1', user_id: 'user-admin', team_id: 'team-1', confirmed_at: NOW + 10, strokes, assets: null },
      { collection_id: 'col-1', user_id: 'user-member', team_id: 'team-1', confirmed_at: null, strokes: null, assets: null },
    ]);
    expect(teamInvariantViolations(db)).toEqual([]);

    // 옮긴 DB로 서버가 뜬다. 예전 서명은 목록 없이 나오고, 새로 서명하면 목록이 함께 남는다.
    const { app, as } = await appOn(db);
    const old = await app.inject({ method: 'GET', url: '/assets/signature', headers: as('user-admin-token') });
    const add = await app.inject({
      method: 'POST',
      url: '/assets/items',
      headers: as('user-member-token'),
      payload: { scope: 'mine', category: '노트북', assetCode: 'WNB-1', purpose: '사무용' },
    });
    const sign = await app.inject({
      method: 'POST',
      url: '/assets/confirm',
      headers: as('user-member-token'),
      payload: {
        strokes: [[{ x: 0.5, y: 0.5 }]],
        assetIds: (add.json() as { data: AssetListDto }).data.assets.map((asset) => asset.id),
      },
    });
    const fresh = await app.inject({ method: 'GET', url: '/assets/signature', headers: as('user-member-token') });
    await app.close();
    expect((old.json() as { data: AssetSignatureDto }).data).toEqual({
      userId: 'user-admin',
      signedAt: new Date(NOW + 10).toISOString(),
      strokes: [[{ x: 0.1, y: 0.2 }]],
      assets: null,
    });
    expect([add.statusCode, sign.statusCode]).toEqual([200, 200]);
    expect((fresh.json() as { data: AssetSignatureDto }).data.assets).toEqual([
      expect.objectContaining({ ownerId: 'user-member', assetCode: 'WNB-1' }),
    ]);
  });

  test('adding notice titles: existing notices get the first line of their body, cut to 40 characters', () => {
    const VERSION_BEFORE_NOTICE_TITLES = 24;
    const db = open();
    migrate(db, VERSION_BEFORE_NOTICE_TITLES);
    const insert = db.prepare('INSERT INTO notices (id, body, created_at, updated_at) VALUES (?, ?, ?, ?)');
    insert.run('n1', '서버 점검이 있습니다.', NOW, NOW);
    insert.run('n2', '점검 안내 \n내일 9시부터입니다.', NOW, NOW);
    insert.run('n3', '가'.repeat(50), NOW, NOW);

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(db.prepare('SELECT id, title, body FROM notices ORDER BY id').all()).toEqual([
      { id: 'n1', title: '서버 점검이 있습니다.', body: '서버 점검이 있습니다.' },
      { id: 'n2', title: '점검 안내', body: '점검 안내 \n내일 9시부터입니다.' },
      { id: 'n3', title: '가'.repeat(40), body: '가'.repeat(50) },
    ]);
  });

  test('dropping the weekly report settings works with saved ones in place', async () => {
    const VERSION_WITH_SETTINGS = 33;
    await seedVersion4();
    const db = open();
    migrate(db, VERSION_WITH_SETTINGS);
    db.prepare(`INSERT INTO weekly_report_settings VALUES ('team-1', '2026-12-14', 3, '15:30', 1, 2, '10:00', 5)`).run();

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name = 'weekly_report_settings'`).all()).toEqual([]);
  });

  test('dropping where a typed-in project goes keeps the kind chosen for the week', async () => {
    const VERSION_WITH_PLACEMENT = 36;
    await seedVersion4();
    const db = open();
    migrate(db, VERSION_WITH_PLACEMENT);
    db.prepare(
      `INSERT INTO weekly_report_arrangements VALUES ('team-1', '2026-12-14', 'direct:a', 'kind-1', 'merge', 'project:b')`,
    ).run();

    migrate(db);

    expect(columnsOf(db, 'weekly_report_arrangements')).toEqual(['team_id', 'week_start', 'project_key', 'kind_id']);
    expect(db.prepare('SELECT project_key, kind_id FROM weekly_report_arrangements').all()).toEqual([
      { project_key: 'direct:a', kind_id: 'kind-1' },
    ]);
  });

  test('adding nicknames: existing users get their login ID, cut to 12 characters', () => {
    const VERSION_BEFORE_NICKNAMES = 7;
    const db = open();
    migrate(db, VERSION_BEFORE_NICKNAMES);
    const insert = db.prepare(
      `INSERT INTO users (id, login_id, login_id_lower, slack_id, password_hash, character, created_at)
       VALUES (?, ?, ?, ?, 'x', ?, ?)`,
    );
    insert.run('u1', 'Short_Id', 'short_id', 'U0000AAAA', CHARACTER, NOW);
    insert.run('u2', 'exactly_12ch', 'exactly_12ch', 'U0000BBBB', CHARACTER, NOW);
    insert.run('u3', 'a_twenty_char_login1', 'a_twenty_char_login1', 'U0000CCCC', CHARACTER, NOW);

    migrate(db);

    expect(versionOf(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(db.prepare('SELECT id, login_id, nickname FROM users ORDER BY id').all()).toEqual([
      { id: 'u1', login_id: 'Short_Id', nickname: 'Short_Id' },
      { id: 'u2', login_id: 'exactly_12ch', nickname: 'exactly_12ch' },
      { id: 'u3', login_id: 'a_twenty_char_login1', nickname: 'a_twenty_cha' },
    ]);
    // 닉네임은 중복을 허용한다(유일 인덱스가 없다).
    expect(() => db.prepare("UPDATE users SET nickname = '같은이름'").run()).not.toThrow();
  });
});
