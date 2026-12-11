import { verificationPurposeSchema, type VerificationPurpose } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, text } from '../../db/row.js';

export interface CodeRecord {
  slackId: string;
  purpose: VerificationPurpose;
  codeHash: string;
  attempts: number;
  expiresAt: number;
  createdAt: number;
}

export interface TokenRecord {
  tokenHash: string;
  slackId: string;
  purpose: VerificationPurpose;
  expiresAt: number;
}

export type VerificationEventKind = 'request' | 'failed_confirm';

export interface VerificationEvent {
  slackId: string;
  purpose: VerificationPurpose;
  kind: VerificationEventKind;
  occurredAt: number;
}

export interface VerificationRepository {
  recordEvent(event: VerificationEvent): void;
  /** since 이후(초과)의 기록 수. purpose를 주지 않으면 purpose와 무관하게 센다. */
  countEvents(filter: {
    slackId: string;
    kind: VerificationEventKind;
    since: number;
    purpose?: VerificationPurpose;
  }): number;
  /** slackId+purpose 당 하나만 유지한다. 새로 넣으면 이전 코드는 사라진다. */
  replaceCode(code: CodeRecord): void;
  findCode(slackId: string, purpose: VerificationPurpose): CodeRecord | null;
  /** 이 slackId로 마지막에 코드를 요청한 시각 (purpose 무관) */
  lastRequestedAt(slackId: string): number | null;
  incrementAttempts(slackId: string, purpose: VerificationPurpose): void;
  deleteCode(slackId: string, purpose: VerificationPurpose): void;
  insertToken(token: TokenRecord): void;
  /** 만료·사용된 토큰은 돌려주지 않는다. */
  findUsableToken(tokenHash: string, now: number): TokenRecord | null;
  /** 아직 쓸 수 있는 토큰이면 사용 처리하고 true */
  consumeToken(tokenHash: string, now: number): boolean;
  /** 이 토큰으로 한 아이디 중복 확인 횟수를 하나 올리고, 올린 뒤의 값을 돌려준다. */
  countLoginIdCheck(tokenHash: string): number;
  deleteStale(before: number): void;
  /** 이 슬랙 아이디의 인증번호·토큰·요청 기록을 모두 지운다. */
  deleteBySlackId(slackId: string): void;
}

export function createVerificationRepository(db: Db): VerificationRepository {
  return {
    recordEvent: (event) => {
      db.prepare(
        'INSERT INTO verification_events (slack_id, purpose, kind, occurred_at) VALUES (?, ?, ?, ?)',
      ).run(event.slackId, event.purpose, event.kind, event.occurredAt);
    },

    countEvents: ({ slackId, kind, since, purpose }) => {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS total FROM verification_events
           WHERE slack_id = ? AND kind = ? AND occurred_at > ? AND (? IS NULL OR purpose = ?)`,
        )
        .get(slackId, kind, since, purpose ?? null, purpose ?? null);
      return row ? integer(row, 'total') : 0;
    },

    replaceCode: (code) => {
      db.prepare(
        `INSERT OR REPLACE INTO verification_codes
           (slack_id, purpose, code_hash, attempts, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        code.slackId,
        code.purpose,
        code.codeHash,
        code.attempts,
        code.expiresAt,
        code.createdAt,
      );
    },

    findCode: (slackId, purpose) => {
      const row = db
        .prepare('SELECT * FROM verification_codes WHERE slack_id = ? AND purpose = ?')
        .get(slackId, purpose);
      if (!row) return null;
      return {
        slackId: text(row, 'slack_id'),
        purpose: verificationPurposeSchema.parse(row['purpose']),
        codeHash: text(row, 'code_hash'),
        attempts: integer(row, 'attempts'),
        expiresAt: integer(row, 'expires_at'),
        createdAt: integer(row, 'created_at'),
      };
    },

    lastRequestedAt: (slackId) => {
      const row = db
        .prepare('SELECT MAX(created_at) AS last FROM verification_codes WHERE slack_id = ?')
        .get(slackId);
      return row && row['last'] !== null ? integer(row, 'last') : null;
    },

    incrementAttempts: (slackId, purpose) => {
      db.prepare(
        'UPDATE verification_codes SET attempts = attempts + 1 WHERE slack_id = ? AND purpose = ?',
      ).run(slackId, purpose);
    },

    deleteCode: (slackId, purpose) => {
      db.prepare('DELETE FROM verification_codes WHERE slack_id = ? AND purpose = ?').run(
        slackId,
        purpose,
      );
    },

    insertToken: (token) => {
      db.prepare(
        `INSERT INTO verification_tokens (token_hash, slack_id, purpose, expires_at)
         VALUES (?, ?, ?, ?)`,
      ).run(token.tokenHash, token.slackId, token.purpose, token.expiresAt);
    },

    findUsableToken: (tokenHash, now) => {
      const row = db
        .prepare(
          `SELECT * FROM verification_tokens
           WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
        )
        .get(tokenHash, now);
      if (!row) return null;
      return {
        tokenHash: text(row, 'token_hash'),
        slackId: text(row, 'slack_id'),
        purpose: verificationPurposeSchema.parse(row['purpose']),
        expiresAt: integer(row, 'expires_at'),
      };
    },

    consumeToken: (tokenHash, now) => {
      const result = db
        .prepare(
          `UPDATE verification_tokens SET consumed_at = ?
           WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
        )
        .run(now, tokenHash, now);
      return Number(result.changes) === 1;
    },

    countLoginIdCheck: (tokenHash) => {
      const row = db
        .prepare(
          `UPDATE verification_tokens SET login_id_checks = login_id_checks + 1
           WHERE token_hash = ? RETURNING login_id_checks`,
        )
        .get(tokenHash);
      return row ? integer(row, 'login_id_checks') : 0;
    },

    deleteStale: (before) => {
      db.prepare('DELETE FROM verification_codes WHERE expires_at <= ?').run(before);
      db.prepare('DELETE FROM verification_tokens WHERE expires_at <= ?').run(before);
      db.prepare('DELETE FROM verification_events WHERE occurred_at <= ?').run(before);
    },

    deleteBySlackId: (slackId) => {
      db.prepare('DELETE FROM verification_codes WHERE slack_id = ?').run(slackId);
      db.prepare('DELETE FROM verification_tokens WHERE slack_id = ?').run(slackId);
      db.prepare('DELETE FROM verification_events WHERE slack_id = ?').run(slackId);
    },
  };
}
