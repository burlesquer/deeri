import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { UserDto } from '@deeri/shared';
import { buildApp } from '../src/app.js';
import { openDatabase, type Db } from '../src/db/connection.js';
import { LATEST_SCHEMA_VERSION, migrate } from '../src/db/migrate.js';
import { sha256 } from '../src/lib/crypto.js';
import { FakeSender, teamInvariantViolations } from './helpers/testApp.js';

/** teams.weekly_report_manager_user_id가 생기기 직전 버전 */
const VERSION_BEFORE_WEEKLY_REPORT = 26;
const NOW = Date.UTC(2026, 0, 1);
const DAY = 24 * 60 * 60 * 1000;
const CHARACTER = JSON.stringify({ body: 1, hat: 2, face: 0, neck: 1 });

let db: Db;

/** 버전 26: 역할이 흩어진 팀, 혼자인 관리자의 팀, 팀 없는 사용자와 팀을 가리키는 행들 */
function seedVersion26(): void {
  migrate(db, VERSION_BEFORE_WEEKLY_REPORT);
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
    `INSERT INTO teams (id, department, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id,
                        parking_manager_user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertTeam.run('team-1', '연구소', '디자인팀', 'ABCDEF', 'user-admin', 'user-member', 'user-third', 'user-member', NOW);
  insertTeam.run('team-2', '', '혼자팀', 'GHJKLM', 'user-loner', 'user-loner', 'user-loner', 'user-loner', NOW);
  const join = db.prepare('UPDATE users SET team_id = ?, joined_at = ? WHERE id = ?');
  join.run('team-1', NOW, 'user-admin');
  join.run('team-1', NOW + 1000, 'user-member');
  join.run('team-1', NOW + 2000, 'user-third');
  join.run('team-2', NOW, 'user-loner');
  db.prepare('INSERT INTO team_join_requests (user_id, team_id, requested_at) VALUES (?, ?, ?)').run('user-solo', 'team-1', NOW);
  db.prepare(
    `INSERT INTO asset_items (id, team_id, owner_user_id, category, asset_code, purpose, note, created_at)
     VALUES ('item-1', 'team-1', 'user-member', '노트북', 'WNB-1', '사무용', '', ?)`,
  ).run(NOW);
  db.prepare(
    `INSERT INTO parking_accounts (team_id, state, store, parking_lot, coupons, fetched_at)
     VALUES ('team-1', 'verified', '', '', '[]', 1)`,
  ).run();
}

/** teams를 가리키는 표가 하나도 비지 않는지 보려고 모든 표의 행 수를 센다. */
const rowCounts = (): Record<string, unknown> =>
  Object.fromEntries(
    db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all()
      .map((row) => [String(row['name']), db.prepare(`SELECT COUNT(*) AS n FROM ${String(row['name'])}`).get()?.['n']]),
  );

beforeEach(() => {
  db = openDatabase(':memory:');
});
afterEach(() => {
  if (db.isOpen) db.close();
});

describe('migrate: adding the weekly report manager', () => {
  test('every existing team gets its admin as weekly report manager; everything else stays', () => {
    seedVersion26();
    const teamsBefore = db.prepare('SELECT * FROM teams ORDER BY id').all();
    const usersBefore = db.prepare('SELECT * FROM users ORDER BY id').all();
    const countsBefore = rowCounts();

    migrate(db);

    expect(LATEST_SCHEMA_VERSION).toBeGreaterThan(VERSION_BEFORE_WEEKLY_REPORT);
    expect(teamsBefore).toHaveLength(2);
    expect(db.prepare('SELECT * FROM teams ORDER BY id').all()).toEqual(
      teamsBefore.map((row) => ({ ...row, weekly_report_manager_user_id: row['admin_user_id'] })),
    );
    expect(db.prepare('SELECT * FROM users ORDER BY id').all()).toEqual(usersBefore);
    expect(rowCounts()).toMatchObject(countsBefore);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name = 'teams_new'`).all()).toEqual([]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(teamInvariantViolations(db)).toEqual([]);
  });

  test('the rebuilt table keeps the old rules and adds the new one', () => {
    seedVersion26();
    migrate(db);
    const setTeam = (column: string, value: string | null) =>
      db.prepare(`UPDATE teams SET ${column} = ? WHERE id = 'team-1'`).run(value);

    expect(() => setTeam('weekly_report_manager_user_id', null)).toThrow(/NOT NULL/);
    expect(() => setTeam('weekly_report_manager_user_id', 'nobody')).toThrow(/FOREIGN KEY/);
    expect(() => setTeam('weekly_report_manager_user_id', 'user-member')).not.toThrow();
    expect(() => setTeam('parking_manager_user_id', null)).toThrow(/NOT NULL/);
    expect(() => setTeam('parking_manager_user_id', 'nobody')).toThrow(/FOREIGN KEY/);
    expect(() => setTeam('department', null)).toThrow(/NOT NULL/);
    expect(() => setTeam('code', 'GHJKLM')).toThrow(/UNIQUE/);
    expect(() => setTeam('admin_user_id', 'user-loner')).toThrow(/UNIQUE/);
  });

  test('tables that point at teams still follow the rebuilt one', () => {
    seedVersion26();
    migrate(db);

    db.prepare('DELETE FROM team_join_requests').run();
    db.prepare(`UPDATE users SET team_id = NULL, joined_at = NULL WHERE team_id = 'team-1'`).run();
    db.prepare(`DELETE FROM teams WHERE id = 'team-1'`).run();

    expect(rowCounts()).toMatchObject({ teams: 1, asset_items: 0, parking_accounts: 0 });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  test('the app runs on the upgraded database: the admin is the weekly report manager and can hand it over', async () => {
    seedVersion26();
    migrate(db);
    const app = await buildApp({ db, sender: new FakeSender(), clock: () => NOW + DAY, logger: false, rateLimit: false });
    const as = (userId: string) => ({ authorization: `Bearer ${userId}-token` });
    const teamOf = async (userId: string) =>
      ((await app.inject({ method: 'GET', url: '/me', headers: as(userId) })).json() as { data: UserDto }).data.team;

    const before = [await teamOf('user-admin'), await teamOf('user-member')];
    const assigned = await app.inject({
      method: 'POST',
      url: '/teams/mine/weekly-report-manager',
      headers: as('user-admin'),
      payload: { userId: 'user-member' },
    });
    const after = [await teamOf('user-admin'), await teamOf('user-member')];
    await app.close();

    expect(before).toMatchObject([
      { role: 'admin', weeklyReportManager: true, parkingManager: false },
      { role: 'member', weeklyReportManager: false, parkingManager: true },
    ]);
    expect(assigned.statusCode).toBe(200);
    expect(after).toMatchObject([{ weeklyReportManager: false }, { weeklyReportManager: true, parkingManager: true }]);
  });
});
