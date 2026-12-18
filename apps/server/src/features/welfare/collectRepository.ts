import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';

export interface CollectState {
  lastCollectedAt: number | null;
  /** PC가 알려 온 마지막 실패. 그 뒤 성공하면 지워진다. */
  lastError: { reason: string; at: number } | null;
}

export interface MonthState {
  /** 그 달을 마지막으로 올린 때 */
  collectedAt: number | null;
  /** 내역이 있던 달에 빈 결과가 한 번 왔다 */
  emptyPending: boolean;
}

const NO_STATE: CollectState = { lastCollectedAt: null, lastError: null };
const NO_MONTH: MonthState = { collectedAt: null, emptyPending: false };

function toState(row: Row): CollectState {
  const reason = nullableText(row, 'last_error');
  const at = nullableInteger(row, 'last_error_at');
  return {
    lastCollectedAt: nullableInteger(row, 'last_collected_at'),
    lastError: reason !== null && at !== null ? { reason, at } : null,
  };
}

const toMonth = (row: Row): MonthState => ({
  collectedAt: nullableInteger(row, 'collected_at'),
  emptyPending: integer(row, 'empty_pending') === 1,
});

/** 사람별 수집 상태(마지막 수집·마지막 실패)와 달별 수집 표시 */
export interface WelfareCollectRepository {
  state(userId: string): CollectState;
  markCollected(userId: string, teamId: string, at: number): void;
  markFailed(userId: string, teamId: string, reason: string, at: number): void;
  clearError(userId: string): void;
  month(userId: string, month: string): MonthState;
  /** 표시가 남아 있는 달들. collectedAt이 null이면 옛 달을 채우다 한 번 실패한 달이다. */
  months(userId: string): Map<string, MonthState>;
  saveMonth(userId: string, teamId: string, month: string, state: MonthState): void;
  /** 카드가 바뀌었을 때: 그 사람의 수집 상태를 모두 지운다. */
  deleteUser(userId: string): void;
  deleteMonthsBefore(month: string): void;
}

export function createWelfareCollectRepository(db: Db): WelfareCollectRepository {
  return {
    state: (userId) => {
      const row = db.prepare('SELECT * FROM welfare_collect_state WHERE user_id = ?').get(userId);
      return row ? toState(row) : NO_STATE;
    },

    markCollected: (userId, teamId, at) => {
      db.prepare(
        `INSERT INTO welfare_collect_state (user_id, team_id, last_collected_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET
           team_id = excluded.team_id, last_collected_at = excluded.last_collected_at,
           last_error = NULL, last_error_at = NULL`,
      ).run(userId, teamId, at);
    },

    markFailed: (userId, teamId, reason, at) => {
      db.prepare(
        `INSERT INTO welfare_collect_state (user_id, team_id, last_error, last_error_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET
           team_id = excluded.team_id, last_error = excluded.last_error,
           last_error_at = excluded.last_error_at`,
      ).run(userId, teamId, reason, at);
    },

    clearError: (userId) => {
      db.prepare(
        'UPDATE welfare_collect_state SET last_error = NULL, last_error_at = NULL WHERE user_id = ?',
      ).run(userId);
    },

    month: (userId, month) => {
      const row = db
        .prepare('SELECT * FROM welfare_month_state WHERE user_id = ? AND month = ?')
        .get(userId, month);
      return row ? toMonth(row) : NO_MONTH;
    },

    months: (userId) =>
      new Map(
        db
          .prepare('SELECT * FROM welfare_month_state WHERE user_id = ?')
          .all(userId)
          .map((row) => [text(row, 'month'), toMonth(row)]),
      ),

    saveMonth: (userId, teamId, month, state) => {
      db.prepare(
        `INSERT INTO welfare_month_state (user_id, team_id, month, collected_at, empty_pending)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id, month) DO UPDATE SET
           team_id = excluded.team_id, collected_at = excluded.collected_at,
           empty_pending = excluded.empty_pending`,
      ).run(userId, teamId, month, state.collectedAt, state.emptyPending ? 1 : 0);
    },

    deleteUser: (userId) => {
      db.prepare('DELETE FROM welfare_collect_state WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM welfare_month_state WHERE user_id = ?').run(userId);
    },

    deleteMonthsBefore: (month) => {
      db.prepare('DELETE FROM welfare_month_state WHERE month < ?').run(month);
    },
  };
}
