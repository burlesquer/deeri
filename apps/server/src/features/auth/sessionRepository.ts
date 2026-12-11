import type { Db } from '../../db/connection.js';
import { integer, text } from '../../db/row.js';

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  expiresAt: number;
  createdAt: number;
}

export interface SessionRepository {
  insert(session: SessionRecord): void;
  findByTokenHash(tokenHash: string): SessionRecord | null;
  deleteByTokenHash(tokenHash: string): void;
  deleteByUser(userId: string): void;
  /** 이 세션 하나만 남기고 그 사용자의 나머지 세션을 지운다. */
  deleteOthersOfUser(userId: string, keepTokenHash: string): void;
  deleteExpired(now: number): void;
}

export function createSessionRepository(db: Db): SessionRepository {
  return {
    insert: (session) => {
      db.prepare(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
      ).run(session.tokenHash, session.userId, session.expiresAt, session.createdAt);
    },

    findByTokenHash: (tokenHash) => {
      const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash);
      if (!row) return null;
      return {
        tokenHash: text(row, 'token_hash'),
        userId: text(row, 'user_id'),
        expiresAt: integer(row, 'expires_at'),
        createdAt: integer(row, 'created_at'),
      };
    },

    deleteByTokenHash: (tokenHash) => {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    },

    deleteByUser: (userId) => {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    },

    deleteOthersOfUser: (userId, keepTokenHash) => {
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(
        userId,
        keepTokenHash,
      );
    },

    deleteExpired: (now) => {
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    },
  };
}
