import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { openDatabase, type Db } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';

/** 0.1.21까지 배포된 버전 */
const RELEASED_VERSION = 26;
const HOUR = 60 * 60 * 1000;
const WINDOW = 60 * HOUR;
const STROKES = '[[{"x":0.2,"y":0.5}]]';
const CHARACTER = JSON.stringify({ body: 1, hat: 2, face: 0, neck: 1 });
const now = Date.now();

/** 지금부터 delta달 떨어진 달 (KST) */
const monthAt = (delta: number): string => {
  const kst = new Date(now + 9 * HOUR);
  return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() + delta, 1)).toISOString().slice(0, 7);
};
const LAST_MONTH = monthAt(-1);

let db: Db;

function seedPeople(): void {
  const insertUser = db.prepare(
    `INSERT INTO users (id, login_id, login_id_lower, nickname, slack_id, password_hash, character, created_at)
     VALUES (?, ?, ?, ?, ?, 'x', ?, 1)`,
  );
  const insertTeam = db.prepare(
    `INSERT INTO teams (id, department, name, code, admin_user_id, welfare_manager_user_id, asset_manager_user_id,
                        parking_manager_user_id, created_at)
     VALUES (?, '', ?, ?, ?, ?, ?, ?, 1)`,
  );
  const people = ['ann', 'bob', 'cat', 'dan'];
  people.forEach((id, index) => insertUser.run(id, `${id}_login`, `${id}_login`, id, `U0000000${index}`, CHARACTER));
  insertTeam.run('team-1', '픽셀팀', 'ABCDEF', 'ann', 'ann', 'ann', 'ann');
  insertTeam.run('team-2', '다른팀', 'GHJKLM', 'dan', 'dan', 'dan', 'dan');
  for (const id of people) {
    db.prepare('UPDATE users SET team_id = ?, joined_at = 1 WHERE id = ?').run(id === 'dan' ? 'team-2' : 'team-1', id);
  }
}

function seedWelfare(userId: string, teamId: string): void {
  db.prepare(
    `INSERT INTO welfare_accounts (user_id, team_id, login_id_masked, card_suffix, verified_at, first_verified_at)
     VALUES (?, ?, '**', '1234', 1, 1)`,
  ).run(userId, teamId);
  db.prepare(
    `INSERT INTO welfare_prev_balances (user_id, team_id, month, amount, set_by, set_at) VALUES (?, ?, '2026-01', 0, ?, 1)`,
  ).run(userId, teamId, userId);
}

const seedCapture = (userId: string, teamId: string, month: string, createdAt: number, signedAt: number | null) =>
  db
    .prepare(
      `INSERT INTO welfare_captures (user_id, team_id, month, file_path, width, height, created_at, signed_at)
       VALUES (?, ?, ?, 'a.png', 1, 1, ?, ?)`,
    )
    .run(userId, teamId, month, createdAt, signedAt);

const plain = (rows: unknown[]): unknown[] => rows.map((row) => ({ ...(row as object) }));
const collections = (feature: string) =>
  plain(
    db
      .prepare(
        `SELECT team_id, scope, requested_at, deadline, closed_at, recalled_at FROM collections
         WHERE feature = ? ORDER BY team_id, scope`,
      )
      .all(feature),
  );
const members = (feature: string) =>
  plain(
    db
      .prepare(
        `SELECT c.team_id, m.user_id, m.signed_at, m.strokes, m.content
         FROM collection_members m JOIN collections c ON c.id = m.collection_id
         WHERE c.feature = ? ORDER BY c.team_id, m.user_id`,
      )
      .all(feature),
  );

beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db, RELEASED_VERSION);
  seedPeople();
});
afterEach(() => db.close());

describe('migrate: the released asset collection', () => {
  beforeEach(() => {
    db.prepare(`INSERT INTO asset_collections (id, team_id, requested_at) VALUES ('col-1', 'team-1', ?)`).run(now);
    db.prepare(`INSERT INTO asset_collections (id, team_id, requested_at) VALUES ('col-2', 'team-2', ?)`).run(now);
    const insert = db.prepare(
      `INSERT INTO asset_submissions (collection_id, user_id, team_id, confirmed_at, strokes, assets) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insert.run('col-1', 'ann', 'team-1', now + 1, STROKES, '[]');
    insert.run('col-1', 'bob', 'team-1', null, null, null);
    insert.run('col-2', 'dan', 'team-2', null, null, null);
  });

  test('keeps its team, 60 hour deadline, targets and signatures', () => {
    migrate(db);
    const base = { scope: '', requested_at: now, deadline: now + WINDOW, closed_at: null, recalled_at: null };
    expect(collections('asset')).toEqual([
      { team_id: 'team-1', ...base },
      { team_id: 'team-2', ...base },
    ]);
    expect(members('asset')).toEqual([
      { team_id: 'team-1', user_id: 'ann', signed_at: now + 1, strokes: STROKES, content: '[]' },
      { team_id: 'team-1', user_id: 'bob', signed_at: null, strokes: null, content: null },
      { team_id: 'team-2', user_id: 'dan', signed_at: null, strokes: null, content: null },
    ]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  test('the old tables stay as they were', () => {
    const before = plain(db.prepare('SELECT * FROM asset_submissions ORDER BY user_id').all());
    migrate(db);
    expect(plain(db.prepare('SELECT * FROM asset_submissions ORDER BY user_id').all())).toEqual(before);
  });
});

describe('migrate: welfare captures that are waiting for a signature', () => {
  test('become an active collection of that month, with the latest open deadline', () => {
    for (const id of ['ann', 'bob', 'cat']) seedWelfare(id, 'team-1');
    seedCapture('ann', 'team-1', LAST_MONTH, now - 10 * HOUR, now - HOUR);
    seedCapture('bob', 'team-1', LAST_MONTH, now - 5 * HOUR, null);

    migrate(db);

    expect(collections('welfare')).toEqual([
      {
        team_id: 'team-1',
        scope: LAST_MONTH,
        requested_at: now - 10 * HOUR,
        deadline: now - 5 * HOUR + WINDOW,
        closed_at: null,
        recalled_at: null,
      },
    ]);
    const none = { team_id: 'team-1', strokes: null, content: null };
    expect(members('welfare')).toEqual([
      { ...none, user_id: 'ann', signed_at: now - HOUR },
      { ...none, user_id: 'bob', signed_at: null },
      { ...none, user_id: 'cat', signed_at: null },
    ]);
  });

  test('nothing is made when everyone signed, the deadline passed, or the month is not over', () => {
    seedWelfare('ann', 'team-1');
    seedWelfare('dan', 'team-2');
    seedCapture('ann', 'team-1', LAST_MONTH, now - HOUR, now);
    seedCapture('ann', 'team-1', monthAt(0), now - HOUR, null);
    seedCapture('dan', 'team-2', LAST_MONTH, now - WINDOW - HOUR, null);
    migrate(db);
    expect(collections('welfare')).toEqual([]);
  });
});

describe('migrate: the month a balance was first entered', () => {
  test('is the month they verified when that is earlier, so nobody drops out of a past ledger', () => {
    seedWelfare('ann', 'team-1');
    seedWelfare('bob', 'team-1');
    // 2025-12-31 16:00 UTC는 한국 시각으로 2026년 1월 1일이다.
    const verified = db.prepare('UPDATE welfare_accounts SET first_verified_at = ? WHERE user_id = ?');
    verified.run(Date.UTC(2025, 11, 31, 16), 'ann');
    verified.run(Date.UTC(2026, 5, 1), 'bob');
    db.prepare(`UPDATE welfare_prev_balances SET month = '2026-03'`).run();

    migrate(db);

    expect(plain(db.prepare('SELECT user_id, month, since_month FROM welfare_prev_balances ORDER BY user_id').all())).toEqual([
      { user_id: 'ann', month: '2026-03', since_month: '2026-01' },
      { user_id: 'bob', month: '2026-03', since_month: '2026-03' },
    ]);
  });

  test('a second month can be added next to the balance that was already there', () => {
    seedWelfare('ann', 'team-1');
    migrate(db);
    const insert = db.prepare(`INSERT INTO welfare_prev_balances VALUES ('ann', 'team-1', ?, '2026-01', 500, 'ann', 2)`);
    insert.run('2026-04');

    expect(() => insert.run('2026-04')).toThrow();
    expect(plain(db.prepare('SELECT month, amount, set_at FROM welfare_prev_balances ORDER BY month').all())).toEqual([
      { month: '2026-01', amount: 0, set_at: 1 },
      { month: '2026-04', amount: 500, set_at: 2 },
    ]);
  });
});

describe('migrate: keeping the excel of ended collections', () => {
  test('only the latest collection of each scope can still be kept; former ones are marked as done without content', () => {
    migrate(db, 32);
    const insert = db.prepare(
      `INSERT INTO collections (id, team_id, feature, scope, requested_at, deadline, recalled_at) VALUES (?, 'team-1', ?, ?, ?, ?, ?)`,
    );
    insert.run('old', 'asset', '', 1, 2, null);
    insert.run('latest', 'asset', '', 3, 4, null);
    insert.run('recalled', 'asset', '', 5, 6, 5);
    insert.run('may', 'welfare', '2026-05', 1, 2, null);
    insert.run('june', 'welfare', '2026-06', 3, 4, null);

    migrate(db);

    expect(plain(db.prepare('SELECT id, closed_at FROM collections ORDER BY id').all())).toEqual([
      { id: 'june', closed_at: null },
      { id: 'latest', closed_at: null },
      { id: 'may', closed_at: null },
      { id: 'old', closed_at: 2 },
      { id: 'recalled', closed_at: null },
    ]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM collection_ledgers').get()).toMatchObject({ n: 0 });
  });
});
