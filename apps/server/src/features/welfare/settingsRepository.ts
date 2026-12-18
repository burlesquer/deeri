import type { WelfareAlarmsDto } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, text } from '../../db/row.js';
import type { BalanceAnchor } from './balance.js';

export interface CreditEntry {
  effectiveMonth: string;
  amount: number;
}

export interface PrevBalanceEntry extends BalanceAnchor {
  userId: string;
  teamId: string;
}

const ALARMS_OFF: WelfareAlarmsDto = { briefing: false, newItems: false, capture: false };

/** 알림 설정, 전월 잔액, 팀 크레딧, 예약 작업 표시 */
export interface WelfareSettingsRepository {
  /** 행이 없으면 모두 꺼짐 */
  alarms(userId: string): WelfareAlarmsDto;
  saveAlarms(userId: string, teamId: string, alarms: WelfareAlarmsDto): void;
  /** 기입한 달마다 하나. 이른 달부터 */
  prevBalances(userId: string): BalanceAnchor[];
  /** 전월 잔액을 처음 기입한 달. 나중에 금액을 고쳐도 바뀌지 않는다. 기입한 적이 없으면 null */
  balanceSince(userId: string): string | null;
  listPrevBalances(): PrevBalanceEntry[];
  /** 그 달의 값만 적는다. 앞서 다른 달에 기입한 값은 남는다. */
  savePrevBalance(entry: {
    userId: string;
    teamId: string;
    month: string;
    amount: number;
    setBy: string;
    setAt: number;
  }): void;
  /** 인증을 해제했다: 다시 인증하면 전월 잔액을 처음처럼 새로 받는다. */
  deletePrevBalance(userId: string): void;
  /** 오래된 내역을 폐기하기 전에: anchor의 달보다 앞서 기입한 값들을, 그 달까지 굴린 값 하나로 바꾼다. */
  carryForward(userId: string, anchor: BalanceAnchor): void;
  credits(teamId: string): CreditEntry[];
  saveCredit(teamId: string, effectiveMonth: string, amount: number): void;
  hasRun(job: string, runKey: string): boolean;
  markRun(job: string, runKey: string, at: number): void;
  deleteRunsBefore(before: number): void;
}

const flag = (value: boolean): number => (value ? 1 : 0);

export function createWelfareSettingsRepository(db: Db): WelfareSettingsRepository {
  return {
    alarms: (userId) => {
      const row = db.prepare('SELECT * FROM welfare_alarms WHERE user_id = ?').get(userId);
      if (!row) return ALARMS_OFF;
      return {
        briefing: integer(row, 'briefing') === 1,
        newItems: integer(row, 'new_items') === 1,
        capture: integer(row, 'capture') === 1,
      };
    },

    saveAlarms: (userId, teamId, alarms) => {
      db.prepare(
        `INSERT INTO welfare_alarms (user_id, team_id, briefing, new_items, capture)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET
           team_id = excluded.team_id, briefing = excluded.briefing,
           new_items = excluded.new_items, capture = excluded.capture`,
      ).run(userId, teamId, flag(alarms.briefing), flag(alarms.newItems), flag(alarms.capture));
    },

    prevBalances: (userId) =>
      db
        .prepare('SELECT month, amount FROM welfare_prev_balances WHERE user_id = ? ORDER BY month')
        .all(userId)
        .map((row) => ({ month: text(row, 'month'), amount: integer(row, 'amount') })),

    balanceSince: (userId) => {
      const row = db.prepare('SELECT since_month FROM welfare_prev_balances WHERE user_id = ? ORDER BY since_month LIMIT 1').get(userId);
      return row ? text(row, 'since_month') : null;
    },

    listPrevBalances: () =>
      db
        .prepare('SELECT user_id, team_id, month, amount FROM welfare_prev_balances')
        .all()
        .map((row) => ({
          userId: text(row, 'user_id'),
          teamId: text(row, 'team_id'),
          month: text(row, 'month'),
          amount: integer(row, 'amount'),
        })),

    savePrevBalance: (entry) => {
      db.prepare(
        `INSERT INTO welfare_prev_balances (user_id, team_id, month, since_month, amount, set_by, set_at)
         VALUES (?, ?, ?, COALESCE((SELECT MIN(since_month) FROM welfare_prev_balances WHERE user_id = ?), ?), ?, ?, ?)
         ON CONFLICT (user_id, month) DO UPDATE SET
           team_id = excluded.team_id, amount = excluded.amount,
           set_by = excluded.set_by, set_at = excluded.set_at`,
      ).run(entry.userId, entry.teamId, entry.month, entry.userId, entry.month, entry.amount, entry.setBy, entry.setAt);
    },

    deletePrevBalance: (userId) => {
      db.prepare('DELETE FROM welfare_prev_balances WHERE user_id = ?').run(userId);
    },

    carryForward: (userId, { month, amount }) => {
      // 그 달에 직접 기입한 값이 있으면 그 값이 맞다: 앞의 것만 지운다.
      db.prepare(
        `INSERT INTO welfare_prev_balances (user_id, team_id, month, since_month, amount, set_by, set_at)
         SELECT user_id, team_id, ?, since_month, ?, set_by, set_at FROM welfare_prev_balances
         WHERE user_id = ? AND month < ? ORDER BY month DESC LIMIT 1
         ON CONFLICT (user_id, month) DO NOTHING`,
      ).run(month, amount, userId, month);
      db.prepare('DELETE FROM welfare_prev_balances WHERE user_id = ? AND month < ?').run(userId, month);
    },

    credits: (teamId) =>
      db
        .prepare('SELECT effective_month, amount FROM welfare_team_credits WHERE team_id = ?')
        .all(teamId)
        .map((row) => ({
          effectiveMonth: text(row, 'effective_month'),
          amount: integer(row, 'amount'),
        })),

    saveCredit: (teamId, effectiveMonth, amount) => {
      db.prepare(
        `INSERT INTO welfare_team_credits (team_id, effective_month, amount) VALUES (?, ?, ?)
         ON CONFLICT (team_id, effective_month) DO UPDATE SET amount = excluded.amount`,
      ).run(teamId, effectiveMonth, amount);
    },

    hasRun: (job, runKey) =>
      db
        .prepare('SELECT 1 AS found FROM welfare_job_runs WHERE job = ? AND run_key = ?')
        .get(job, runKey) !== undefined,

    markRun: (job, runKey, at) => {
      db.prepare(
        'INSERT OR IGNORE INTO welfare_job_runs (job, run_key, ran_at) VALUES (?, ?, ?)',
      ).run(job, runKey, at);
    },

    deleteRunsBefore: (before) => {
      db.prepare('DELETE FROM welfare_job_runs WHERE ran_at < ?').run(before);
    },
  };
}
