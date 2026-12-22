import type { Db } from '../../db/connection.js';
import { integer, text } from '../../db/row.js';

export interface AsanaMeetingRepository {
  /** 이 계정이 회의 목록을 한 번이라도 올렸는가 */
  started(userId: string): boolean;
  start(userId: string, at: number): void;
  seenGids(userId: string): string[];
  count(userId: string): number;
  /** 이미 본 회의면 그대로 둔다(처음 본 때를 지킨다). */
  markSeen(userId: string, gids: readonly string[], at: number): void;
  remove(userId: string, gids: readonly string[]): void;
  /** 이 계정의 아사나 계정 번호를 적는다(있으면 바꾼다). */
  saveAccount(userId: string, asanaGid: string, at: number): void;
  removeAccount(userId: string): void;
  /** 이 아사나 계정 번호들을 적어 둔 Deeri 사용자 */
  usersOf(asanaGids: readonly string[]): string[];
}

export function createAsanaMeetingRepository(db: Db): AsanaMeetingRepository {
  return {
    started: (userId) => db.prepare('SELECT 1 AS found FROM asana_meeting_state WHERE user_id = ?').get(userId) !== undefined,

    start: (userId, at) => {
      db.prepare('INSERT OR IGNORE INTO asana_meeting_state (user_id, started_at) VALUES (?, ?)').run(userId, at);
    },

    seenGids: (userId) =>
      db
        .prepare('SELECT gid FROM asana_meeting_seen WHERE user_id = ?')
        .all(userId)
        .map((row) => text(row, 'gid')),

    count: (userId) => {
      const row = db.prepare('SELECT COUNT(*) AS n FROM asana_meeting_seen WHERE user_id = ?').get(userId);
      return row ? integer(row, 'n') : 0;
    },

    markSeen: (userId, gids, at) => {
      const insert = db.prepare('INSERT OR IGNORE INTO asana_meeting_seen (user_id, gid, seen_at) VALUES (?, ?, ?)');
      for (const gid of gids) insert.run(userId, gid, at);
    },

    remove: (userId, gids) => {
      const remove = db.prepare('DELETE FROM asana_meeting_seen WHERE user_id = ? AND gid = ?');
      for (const gid of gids) remove.run(userId, gid);
    },

    saveAccount: (userId, asanaGid, at) => {
      db.prepare(
        `INSERT INTO asana_accounts (user_id, asana_gid, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET asana_gid = excluded.asana_gid, updated_at = excluded.updated_at`,
      ).run(userId, asanaGid, at);
    },

    removeAccount: (userId) => {
      db.prepare('DELETE FROM asana_accounts WHERE user_id = ?').run(userId);
    },

    usersOf: (asanaGids) => {
      const find = db.prepare('SELECT user_id FROM asana_accounts WHERE asana_gid = ?');
      return [...new Set(asanaGids.flatMap((gid) => find.all(gid).map((row) => text(row, 'user_id'))))];
    },
  };
}
