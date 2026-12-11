import type { Db } from '../../db/connection.js';
import type { PostCommit, TeamWelfareHooks } from '../teams/service.js';
import type { CaptureStore } from './captureStore.js';

/** 사용자별 복리후생비 자료가 들어 있는 테이블 (모두 user_id, team_id 컬럼이 있다) */
const USER_TABLES = [
  'welfare_accounts',
  'welfare_released_cards',
  'welfare_transactions',
  'welfare_collect_state',
  'welfare_captures',
  'welfare_alarms',
  'welfare_prev_balances',
  'welfare_month_state',
] as const;
const TEAM_TABLES = ['welfare_team_credits', 'welfare_team_slack'] as const;

export interface CleanupLogger {
  warn(fields: object, message: string): void;
}

interface Deps {
  db: Db;
  store: Pick<CaptureStore, 'removeUser' | 'removeTeam'>;
  log: CleanupLogger;
}

/**
 * 사람이 팀을 떠나거나 팀이 없어질 때 복리후생비 자료를 지운다.
 * 행은 호출한 쪽 트랜잭션 안에서 지우고, 되돌릴 수 없는 일(파일 삭제)은 커밋 뒤로 미룬다.
 * 연속 로그인 실패 횟수(welfare_login_failures)는 사람에 걸려 있어 팀을 떠나도 남는다.
 */
export function createWelfareCleanup({ db, store, log }: Deps): TeamWelfareHooks {
  /** 파일을 못 지워도 요청은 이미 끝났다. 로그만 남긴다. */
  const quietly = (what: string, action: () => void): void => {
    try {
      action();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      log.warn({ what, reason }, 'welfare cleanup step failed');
    }
  };

  return {
    removeUser(userId, teamId): PostCommit {
      for (const table of USER_TABLES) {
        db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
      }
      return () => quietly('remove captures', () => store.removeUser(teamId, userId));
    },

    removeTeam(teamId): PostCommit {
      for (const table of [...USER_TABLES, ...TEAM_TABLES]) {
        db.prepare(`DELETE FROM ${table} WHERE team_id = ?`).run(teamId);
      }
      return () => quietly('remove captures', () => store.removeTeam(teamId));
    },
  };
}
