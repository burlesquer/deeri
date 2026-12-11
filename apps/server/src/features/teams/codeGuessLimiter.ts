import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { MINUTE_MS } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import { integer } from '../../db/row.js';

/** 팀 코드는 팀원만 아는 값이라, 틀린 코드를 계속 넣어 보는 것을 사용자별로 막는다. */
export const MAX_FAILED_CODE_LOOKUPS = 10;
export const FAILED_CODE_LOOKUP_WINDOW_MS = 60 * MINUTE_MS;

export interface CodeGuessLimiter {
  /** 최근 한 시간 동안 틀린 횟수가 한도에 닿았으면 RATE_LIMITED를 던진다. 코드로 팀을 찾기 전에 부른다. */
  assertAllowed(userId: string): void;
  recordFailure(userId: string): void;
  /** 회원 탈퇴 때 그 사용자의 기록을 지운다. */
  forget(userId: string): void;
}

export function createCodeGuessLimiter(db: Db, clock: Clock): CodeGuessLimiter {
  const windowStart = (): number => clock() - FAILED_CODE_LOOKUP_WINDOW_MS;

  return {
    assertAllowed(userId) {
      const row = db
        .prepare('SELECT COUNT(*) AS n FROM team_code_failures WHERE user_id = ? AND occurred_at > ?')
        .get(userId, windowStart());
      if (row && integer(row, 'n') >= MAX_FAILED_CODE_LOOKUPS) throw new AppError('RATE_LIMITED');
    },

    recordFailure(userId) {
      db.prepare('DELETE FROM team_code_failures WHERE occurred_at <= ?').run(windowStart());
      db.prepare('INSERT INTO team_code_failures (user_id, occurred_at) VALUES (?, ?)').run(
        userId,
        clock(),
      );
    },

    forget(userId) {
      db.prepare('DELETE FROM team_code_failures WHERE user_id = ?').run(userId);
    },
  };
}
