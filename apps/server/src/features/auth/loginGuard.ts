import type { Db } from '../../db/connection.js';
import { integer } from '../../db/row.js';
import { MINUTE_MS, type Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';

/** 계정(로그인 ID)별로, 최근 한 시간 동안 틀릴 수 있는 횟수 */
export const MAX_FAILED_LOGINS = 10;
export const FAILED_LOGIN_WINDOW_MS = 60 * MINUTE_MS;
const BLOCKED_MESSAGE =
  '로그인 시도가 너무 많습니다. 잠시 후 다시 시도하거나 비밀번호를 초기화해 주세요.';

/** 진행 중인 로그인 시도 한 건. 비밀번호가 맞았으면 succeed에 돌려준다. */
export interface LoginAttempt {
  readonly id: number;
}

/**
 * 계정별 로그인 실패 한도.
 * 키는 사용자 행이 아니라 소문자로 바꾼 로그인 아이디 문자열이라, 없는 아이디도 있는 아이디와 똑같이 세고 똑같이 막힌다
 * (아이디가 존재하는지 드러나지 않는다). 키 길이는 로그인 아이디 스키마가 제한한다.
 */
export interface LoginGuard {
  /**
   * 한도에 닿았으면 RATE_LIMITED를 던진다(이때는 기록하지 않으므로 막힌 시도가 차단을 늘리지 못한다).
   * 아니면 이 시도를 실패로 먼저 적어 둔다. 비밀번호 대조(비동기)가 끝나기 전에 자리를 잡아야
   * 동시에 여러 번 찔러도 한도를 넘겨 대조하지 못한다.
   */
  begin(loginId: string): LoginAttempt;
  /** 비밀번호가 맞았다: 이 시도의 기록만 지운다. 그 전의 실패는 한 시간이 지나야 사라진다. */
  succeed(attempt: LoginAttempt): void;
  /** 슬랙 인증을 거친 비밀번호 재설정 뒤에 부른다. 본인은 곧바로 다시 로그인할 수 있다. */
  clear(loginId: string): void;
}

export function createLoginGuard(db: Db, clock: Clock): LoginGuard {
  const keyOf = (loginId: string): string => loginId.toLowerCase();

  return {
    begin(loginId) {
      const key = keyOf(loginId);
      const now = clock();
      const windowStart = now - FAILED_LOGIN_WINDOW_MS;
      const row = db
        .prepare('SELECT COUNT(*) AS n FROM login_failures WHERE login_key = ? AND occurred_at > ?')
        .get(key, windowStart);
      if (row && integer(row, 'n') >= MAX_FAILED_LOGINS) {
        throw new AppError('RATE_LIMITED', BLOCKED_MESSAGE);
      }
      db.prepare('DELETE FROM login_failures WHERE occurred_at <= ?').run(windowStart);
      const inserted = db
        .prepare('INSERT INTO login_failures (login_key, occurred_at) VALUES (?, ?)')
        .run(key, now);
      return { id: Number(inserted.lastInsertRowid) };
    },

    succeed(attempt) {
      db.prepare('DELETE FROM login_failures WHERE id = ?').run(attempt.id);
    },

    clear(loginId) {
      db.prepare('DELETE FROM login_failures WHERE login_key = ?').run(keyOf(loginId));
    },
  };
}
