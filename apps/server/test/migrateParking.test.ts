import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { ParkingOverviewDto, ParkingStatusDto, UserDto } from '@deeri/shared';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db/connection.js';
import { LATEST_SCHEMA_VERSION, migrate } from '../src/db/migrate.js';
import { sha256 } from '../src/lib/crypto.js';
import { FakeSender, teamInvariantViolations } from './helpers/testApp.js';

/** teams.parking_manager_user_id와 주차 표가 생기기 직전 버전 */
const VERSION_BEFORE_PARKING = 18;
const NOW = Date.UTC(2026, 0, 1);
const DAY = 24 * 60 * 60 * 1000;
const CHARACTER = JSON.stringify({ body: 1, hat: 2, face: 0, neck: 1 });

let db: Db;

const count = (table: string) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.['n'];
const columnsOf = (table: string) =>
  db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((row) => String(row['name']));

/** '적용 중' 표시(applying_since, applying_by_user_id)가 생기기 직전 버전 */
const VERSION_BEFORE_CLAIMS = 19;

/** 버전 18: 역할이 흩어진 팀(관리자·복후비 관리자·자산 관리자가 서로 다르다), 혼자인 관리자의 팀, 팀 없는 사용자 */
function seedVersion18(): void {
  migrate(db, VERSION_BEFORE_PARKING);
  const insertUser = db.prepare(
    `INSERT INTO users (id, login_id, login_id_lower, nickname, slack_id, password_hash, character, created_at)
     VALUES (?, ?, ?, ?, ?, 'x', ?, ?)`,
  );
  const people = [
    ['user-admin', 'team_admin', 'U0000AAAA'],
    ['user-member', 'team_member', 'U0000BBBB'],
    ['user-third', 'third_member', 'U0000CCCC'],
    ['user-loner', 'lone_admin', 'U0000DDDD'],
    ['user-solo', 'solo_user', 'U0000EEEE'],
  ] as const;
  for (const [id, loginId, slackId] of people) {
    insertUser.run(id, loginId, loginId, loginId.slice(0, 12), slackId, CHARACTER, NOW);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
      sha256(`${id}-token`),
      id,
      NOW + 30 * DAY,
      NOW,
    );
  }
  const insertTeam = db.prepare(
    `INSERT INTO teams (id, department, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertTeam.run('team-1', '연구소', '디자인팀', 'ABCDEF', 'user-admin', 'user-member', 'user-third', NOW);
  insertTeam.run('team-2', '', '혼자팀', 'GHJKLM', 'user-loner', 'user-loner', 'user-loner', NOW);
  const join = db.prepare('UPDATE users SET team_id = ?, joined_at = ? WHERE id = ?');
  join.run('team-1', NOW, 'user-admin');
  join.run('team-1', NOW + 1000, 'user-member');
  join.run('team-1', NOW + 2000, 'user-third');
  join.run('team-2', NOW, 'user-loner');
  db.prepare('INSERT INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)').run(
    'user-solo',
    'team-1',
    NOW,
  );
  db.prepare(
    `INSERT INTO asset_items (id, team_id, owner_user_id, category, asset_code, purpose, note, created_at)
     VALUES ('item-1', 'team-1', 'user-member', '노트북', 'WNB-1', '사무용', '', ?)`,
  ).run(NOW);
}

const insertRequest = (id: string, teamId: string, requesterId: string, deciderId: string | null) =>
  db
    .prepare(
      `INSERT INTO parking_requests (id, team_id, requester_user_id, car_number, coupon_key, coupon_name,
                                     department, user_name, company, reason, memo, state, created_at,
                                     decided_at, decided_by_user_id, seen)
       VALUES (?, ?, ?, '12가3456', 'k', '1시간', '', '', '', '', '', ?, ?, ?, ?, ?)`,
    )
    .run(id, teamId, requesterId, deciderId ? 'approved' : 'pending', NOW, deciderId ? NOW + 1 : null, deciderId, deciderId ? 0 : 1);

beforeEach(() => {
  db = openDatabase(':memory:');
});
afterEach(() => {
  if (db.isOpen) db.close();
});

describe('migrate: adding parking', () => {
  test('every existing team gets its admin as parking manager; other roles and rows stay', () => {
    seedVersion18();
    const usersBefore = db.prepare('SELECT * FROM users ORDER BY id').all();

    migrate(db);

    expect(LATEST_SCHEMA_VERSION).toBeGreaterThan(VERSION_BEFORE_PARKING);
    expect(db.prepare('SELECT * FROM teams ORDER BY id').all()).toEqual([
      {
        id: 'team-1',
        name: '디자인팀',
        code: 'ABCDEF',
        admin_user_id: 'user-admin',
        welfare_manager_user_id: 'user-member',
        asset_manager_user_id: 'user-third',
        parking_manager_user_id: 'user-admin',
        weekly_report_manager_user_id: 'user-admin',
        created_at: NOW,
        department: '연구소',
      },
      {
        id: 'team-2',
        name: '혼자팀',
        code: 'GHJKLM',
        admin_user_id: 'user-loner',
        welfare_manager_user_id: 'user-loner',
        asset_manager_user_id: 'user-loner',
        parking_manager_user_id: 'user-loner',
        weekly_report_manager_user_id: 'user-loner',
        created_at: NOW,
        department: '',
      },
    ]);
    // 테이블을 다시 만들었어도 팀을 가리키던 행은 그대로다.
    expect(db.prepare('SELECT * FROM users ORDER BY id').all()).toEqual(usersBefore);
    expect([count('team_join_requests'), count('sessions'), count('asset_items')]).toEqual([1, 5, 1]);
    expect([count('parking_accounts'), count('parking_requests')]).toEqual([0, 0]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);
  });

  test('the new column and tables enforce their constraints', () => {
    seedVersion18();
    migrate(db);
    const setManager = (value: string | null) =>
      db.prepare(`UPDATE teams SET parking_manager_user_id = ? WHERE id = 'team-1'`).run(value);
    const insertAccount = (teamId: string, state: string) =>
      db
        .prepare(
          `INSERT INTO parking_accounts (team_id, state, store, parking_lot, coupons, fetched_at)
           VALUES (?, ?, '', '', '[]', 1)`,
        )
        .run(teamId, state);

    expect(() => setManager(null)).toThrow(/NOT NULL/);
    expect(() => setManager('nobody')).toThrow(/FOREIGN KEY/);
    expect(() => setManager('user-member')).not.toThrow();
    expect(() => db.prepare(`UPDATE teams SET department = NULL WHERE id = 'team-1'`).run()).toThrow(/NOT NULL/);
    expect(() => db.prepare(`UPDATE teams SET code = 'GHJKLM' WHERE id = 'team-1'`).run()).toThrow(/UNIQUE/);
    expect(() => db.prepare(`UPDATE teams SET admin_user_id = 'user-loner' WHERE id = 'team-1'`).run()).toThrow(/UNIQUE/);

    expect(() => insertAccount('team-1', 'none')).toThrow(/CHECK/);
    expect(() => insertAccount('no-such-team', 'verified')).toThrow(/FOREIGN KEY/);
    expect(() => insertAccount('team-1', 'verified')).not.toThrow();
    expect(() => insertAccount('team-1', 'expired')).toThrow(/UNIQUE|PRIMARY/);

    expect(() => insertRequest('r-bad-user', 'team-1', 'nobody', null)).toThrow(/FOREIGN KEY/);
    expect(() => insertRequest('r-bad-team', 'no-such-team', 'user-member', null)).toThrow(/FOREIGN KEY/);
    expect(() => insertRequest('r-bad-decider', 'team-1', 'user-member', 'nobody')).toThrow(/FOREIGN KEY/);
    expect(() => insertRequest('r-1', 'team-1', 'user-member', null)).not.toThrow();
    expect(() => db.prepare(`UPDATE parking_requests SET state = 'done' WHERE id = 'r-1'`).run()).toThrow(/CHECK/);
    // 처리된 신청에는 처리한 때가 있고, 대기 중인 신청에는 없다.
    expect(() => db.prepare(`UPDATE parking_requests SET state = 'approved' WHERE id = 'r-1'`).run()).toThrow(/CHECK/);
    expect(() => db.prepare(`UPDATE parking_requests SET decided_at = 5 WHERE id = 'r-1'`).run()).toThrow(/CHECK/);
    expect(columnsOf('teams')).toContain('parking_manager_user_id');
  });

  test('the rebuilt teams table is what the new tables point at: rows follow their team and user', () => {
    seedVersion18();
    migrate(db);
    db.prepare(
      `INSERT INTO parking_accounts (team_id, state, store, parking_lot, coupons, fetched_at)
       VALUES ('team-2', 'verified', '', '', '[]', 1)`,
    ).run();
    insertRequest('r-loner', 'team-2', 'user-loner', null);
    insertRequest('r-member', 'team-1', 'user-member', 'user-third');
    insertRequest('r-third', 'team-1', 'user-third', 'user-third');

    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE team_id = 'team-2'`).run();
    db.prepare(`DELETE FROM teams WHERE id = 'team-2'`).run();
    expect([count('parking_accounts'), count('parking_requests')]).toEqual([0, 2]);

    // 사람 행이 지워지면 그 사람의 신청은 함께 지워지고, 그 사람이 처리한 신청은 처리한 사람만 비워진다.
    db.prepare(`UPDATE teams SET asset_manager_user_id = admin_user_id`).run();
    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE id = 'user-third'`).run();
    db.prepare(`DELETE FROM users WHERE id = 'user-third'`).run();
    expect(db.prepare('SELECT id, decided_by_user_id, state FROM parking_requests').all()).toEqual([
      { id: 'r-member', decided_by_user_id: null, state: 'approved' },
    ]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  test('the app runs on the upgraded database: the admin is the parking manager and parking starts empty', async () => {
    seedVersion18();
    migrate(db);
    const app = await buildApp({ db, sender: new FakeSender(), clock: () => NOW + DAY, logger: false, rateLimit: false });
    const as = (userId: string) => ({ authorization: `Bearer ${userId}-token` });

    const me = await app.inject({ method: 'GET', url: '/me', headers: as('user-admin') });
    const member = await app.inject({ method: 'GET', url: '/me', headers: as('user-member') });
    const overview = await app.inject({ method: 'GET', url: '/parking/overview', headers: as('user-admin') });
    const status = await app.inject({ method: 'GET', url: '/parking/status', headers: as('user-third') });
    await app.close();

    expect((me.json() as { data: UserDto }).data.team).toMatchObject({
      role: 'admin',
      welfareManager: false,
      assetManager: false,
      parkingManager: true,
    });
    expect((member.json() as { data: UserDto }).data.team).toMatchObject({ welfareManager: true, parkingManager: false });
    expect((overview.json() as { data: ParkingOverviewDto }).data).toEqual({
      isManager: true,
      managerNickname: 'team_admin',
      account: 'none',
      pendingCount: 0,
      unseenCount: 0,
    });
    expect((status.json() as { data: ParkingStatusDto }).data).toMatchObject({ account: 'none', coupons: [], fetchedAt: null });
  });
});

describe('migrate: adding the applying claim', () => {
  test('existing requests keep their values and are not applying', async () => {
    seedVersion18();
    migrate(db, VERSION_BEFORE_CLAIMS);
    insertRequest('r-pending', 'team-1', 'user-member', null);
    insertRequest('r-done', 'team-1', 'user-third', 'user-admin');
    const before = db.prepare('SELECT * FROM parking_requests ORDER BY id').all();

    migrate(db);

    expect(LATEST_SCHEMA_VERSION).toBeGreaterThan(VERSION_BEFORE_CLAIMS);
    expect(db.prepare('SELECT * FROM parking_requests ORDER BY id').all()).toEqual(
      // 뒤의 마이그레이션이 더하는 칸은 여기서 보지 않는다.
      before.map((row) => expect.objectContaining({ ...row, applying_since: null, applying_by_user_id: null })),
    );
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);

    // 옮긴 DB로 서버가 뜨고, 있던 대기 신청을 잡아 승인할 수 있다.
    const app = await buildApp({ db, sender: new FakeSender(), clock: () => NOW + DAY, logger: false, rateLimit: false });
    const headers = { authorization: 'Bearer user-admin-token' };
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload });
    const list = await app.inject({ method: 'GET', url: '/parking/requests?state=pending', headers });
    const unclaimed = await post('/parking/requests/approve', { id: 'r-pending', appliedCarNumber: '12가3456' });
    const claimed = await post('/parking/requests/claim', { id: 'r-pending' });
    const approved = await post('/parking/requests/approve', { id: 'r-pending', appliedCarNumber: '12가3456' });
    await app.close();
    expect(list.json()).toMatchObject({ data: { items: [{ id: 'r-pending', applying: false }] } });
    expect(unclaimed.statusCode).toBe(400);
    expect(claimed.json()).toMatchObject({ data: { state: 'pending', applying: true } });
    expect(approved.json()).toMatchObject({ data: { state: 'approved', applying: false } });
  });

  test('only a pending request may be marked, and the claimer is a user whose row may go away', () => {
    seedVersion18();
    migrate(db);
    insertRequest('r-pending', 'team-1', 'user-member', null);
    insertRequest('r-done', 'team-1', 'user-member', 'user-admin');
    const mark = (id: string, userId: string) =>
      db.prepare('UPDATE parking_requests SET applying_since = 5, applying_by_user_id = ? WHERE id = ?').run(userId, id);

    expect(() => mark('r-done', 'user-admin')).toThrow(/CHECK/);
    expect(() => mark('r-pending', 'nobody')).toThrow(/FOREIGN KEY/);
    expect(() => mark('r-pending', 'user-third')).not.toThrow();
    // 잡아 둔 채로는 처리된 상태가 될 수 없다.
    expect(() =>
      db.prepare(`UPDATE parking_requests SET state = 'approved', decided_at = 6 WHERE id = 'r-pending'`).run(),
    ).toThrow(/CHECK/);

    db.prepare(`UPDATE teams SET asset_manager_user_id = admin_user_id`).run();
    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE id = 'user-third'`).run();
    db.prepare(`DELETE FROM users WHERE id = 'user-third'`).run();
    expect(
      db.prepare(`SELECT applying_since, applying_by_user_id FROM parking_requests WHERE id = 'r-pending'`).get(),
    ).toEqual({ applying_since: 5, applying_by_user_id: null });
  });
});

describe('migrate: adding the coupon count', () => {
  test('existing requests count as one, and the column keeps to 1..10', () => {
    const VERSION_BEFORE_COUNT = 20;
    seedVersion18();
    migrate(db, VERSION_BEFORE_COUNT);
    insertRequest('r-pending', 'team-1', 'user-member', null);
    insertRequest('r-done', 'team-1', 'user-third', 'user-admin');
    const before = db.prepare('SELECT * FROM parking_requests ORDER BY id').all();

    migrate(db);

    expect(LATEST_SCHEMA_VERSION).toBeGreaterThan(VERSION_BEFORE_COUNT);
    expect(db.prepare('SELECT * FROM parking_requests ORDER BY id').all()).toEqual(
      before.map((row) => expect.objectContaining({ ...row, count: 1 })),
    );
    const setCount = (value: number | null) =>
      db.prepare(`UPDATE parking_requests SET count = ? WHERE id = 'r-pending'`).run(value);
    expect(() => setCount(0)).toThrow(/CHECK/);
    expect(() => setCount(11)).toThrow(/CHECK/);
    expect(() => setCount(null)).toThrow(/NOT NULL/);
    expect(() => setCount(10)).not.toThrow();
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);
  });
});

describe('migrate: adding revocation', () => {
  const VERSION_BEFORE_REVOKE = 21;
  const setState = (id: string, state: string) =>
    db.prepare('UPDATE parking_requests SET state = ? WHERE id = ?').run(state, id);

  /** 버전 21에 있을 수 있는 모든 모양: 대기, 적용 중, 승인, 반려 */
  function seedRequests(): void {
    insertRequest('r-pending', 'team-1', 'user-member', null);
    insertRequest('r-applying', 'team-1', 'user-member', null);
    db.prepare(`UPDATE parking_requests SET applying_since = 7, applying_by_user_id = 'user-admin', count = 3 WHERE id = 'r-applying'`).run();
    insertRequest('r-approved', 'team-1', 'user-third', 'user-admin');
    db.prepare(`UPDATE parking_requests SET applied_car_number = '12가3456' WHERE id = 'r-approved'`).run();
    insertRequest('r-rejected', 'team-1', 'user-third', 'user-admin');
    db.prepare(`UPDATE parking_requests SET state = 'rejected', reject_reason = '사유', seen = 1 WHERE id = 'r-rejected'`).run();
  }

  test('requests of every state keep their values and get empty revocation columns', () => {
    seedVersion18();
    migrate(db, VERSION_BEFORE_REVOKE);
    seedRequests();
    const before = db.prepare('SELECT * FROM parking_requests ORDER BY id').all();
    const indexesBefore = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'parking_requests' ORDER BY name`).all();

    migrate(db);

    expect(LATEST_SCHEMA_VERSION).toBeGreaterThan(VERSION_BEFORE_REVOKE);
    expect(before).toHaveLength(4);
    expect(db.prepare('SELECT * FROM parking_requests ORDER BY id').all()).toEqual(
      before.map((row) =>
        expect.objectContaining({
          ...row,
          revoking_since: null,
          revoking_by_user_id: null,
          revoked_at: null,
          revoked_by_user_id: null,
        }),
      ),
    );
    expect(
      db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'parking_requests' ORDER BY name`).all(),
    ).toEqual(indexesBefore);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name = 'parking_requests_new'`).all()).toEqual([]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);
  });

  test('the rebuilt table keeps the old rules and adds the new ones', () => {
    seedVersion18();
    migrate(db, VERSION_BEFORE_REVOKE);
    seedRequests();
    migrate(db);
    const mark = (id: string, userId: string) =>
      db.prepare('UPDATE parking_requests SET revoking_since = 5, revoking_by_user_id = ? WHERE id = ?').run(userId, id);
    const revoke = (id: string, userId: string) =>
      db
        .prepare(
          `UPDATE parking_requests SET state = 'revoked', revoked_at = 9, revoked_by_user_id = ?,
                                       revoking_since = NULL, revoking_by_user_id = NULL WHERE id = ?`,
        )
        .run(userId, id);

    // 예전 규칙
    expect(() => setState('r-pending', 'done')).toThrow(/CHECK/);
    expect(() => setState('r-pending', 'approved')).toThrow(/CHECK/);
    expect(() => setState('r-applying', 'approved')).toThrow(/CHECK/);
    expect(() => db.prepare(`UPDATE parking_requests SET count = 11 WHERE id = 'r-pending'`).run()).toThrow(/CHECK/);
    expect(() => insertRequest('r-bad', 'team-1', 'nobody', null)).toThrow(/FOREIGN KEY/);
    // 새 규칙: 승인된 신청만 잡을 수 있고, revoked에는 취소한 때가 있어야 하며 다른 상태에는 없어야 한다.
    expect(() => mark('r-pending', 'user-admin')).toThrow(/CHECK/);
    expect(() => mark('r-rejected', 'user-admin')).toThrow(/CHECK/);
    expect(() => mark('r-approved', 'nobody')).toThrow(/FOREIGN KEY/);
    expect(() => mark('r-approved', 'user-member')).not.toThrow();
    expect(() => setState('r-approved', 'revoked')).toThrow(/CHECK/);
    expect(() => db.prepare(`UPDATE parking_requests SET revoked_at = 9 WHERE id = 'r-rejected'`).run()).toThrow(/CHECK/);
    expect(() => revoke('r-pending', 'user-admin')).toThrow(/CHECK/);
    expect(() => revoke('r-approved', 'nobody')).toThrow(/FOREIGN KEY/);
    expect(() => revoke('r-approved', 'user-member')).not.toThrow();

    // 다시 만든 표가 팀과 사람을 제대로 가리킨다: 취소한 사람의 행이 지워지면 이름만 비워진다.
    db.prepare(`UPDATE teams SET welfare_manager_user_id = admin_user_id`).run();
    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE id = 'user-member'`).run();
    db.prepare(`DELETE FROM users WHERE id = 'user-member'`).run();
    expect(db.prepare('SELECT id, state, revoked_at, revoked_by_user_id, decided_by_user_id FROM parking_requests ORDER BY id').all()).toEqual([
      { id: 'r-approved', state: 'revoked', revoked_at: 9, revoked_by_user_id: null, decided_by_user_id: 'user-admin' },
      { id: 'r-rejected', state: 'rejected', revoked_at: null, revoked_by_user_id: null, decided_by_user_id: 'user-admin' },
    ]);
  });

  test('the app runs on the upgraded rows: an old approval can be revoked', async () => {
    seedVersion18();
    migrate(db, VERSION_BEFORE_REVOKE);
    seedRequests();
    migrate(db);
    const app = await buildApp({ db, sender: new FakeSender(), clock: () => NOW + DAY, logger: false, rateLimit: false });
    const headers = { authorization: 'Bearer user-admin-token' };
    const post = (url: string) => app.inject({ method: 'POST', url, headers, payload: { id: 'r-approved' } });

    const done = await app.inject({ method: 'GET', url: '/parking/requests?state=done', headers });
    const pending = await app.inject({ method: 'GET', url: '/parking/requests?state=pending', headers });
    const marked = await post('/parking/requests/revoke/claim');
    const revoked = await post('/parking/requests/revoke');
    await app.close();

    expect(done.json()).toMatchObject({ data: { total: 2 } });
    expect(pending.json()).toMatchObject({
      data: { items: [{ id: 'r-pending', applying: false, count: 1 }, { id: 'r-applying', applying: true, count: 3 }] },
    });
    expect(marked.json()).toMatchObject({ data: { state: 'approved', revoking: true } });
    expect(revoked.json()).toMatchObject({
      data: { state: 'revoked', revoking: false, appliedCarNumber: '12가3456', revokedBy: { id: 'user-admin' } },
    });
  });
});
