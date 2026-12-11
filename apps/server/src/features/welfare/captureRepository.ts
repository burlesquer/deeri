import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, text, type Row } from '../../db/row.js';

export interface CaptureRecord {
  userId: string;
  teamId: string;
  month: string;
  /** 캡처 폴더 기준 상대 경로 */
  filePath: string;
  width: number;
  height: number;
  createdAt: number;
  signedAt: number | null;
}

function toCapture(row: Row): CaptureRecord {
  return {
    userId: text(row, 'user_id'),
    teamId: text(row, 'team_id'),
    month: text(row, 'month'),
    filePath: text(row, 'file_path'),
    width: integer(row, 'width'),
    height: integer(row, 'height'),
    createdAt: integer(row, 'created_at'),
    signedAt: nullableInteger(row, 'signed_at'),
  };
}

export interface WelfareCaptureRepository {
  find(userId: string, month: string): CaptureRecord | null;
  /** issuedAfter보다 뒤에 발급됐고 아직 서명하지 않은 캡처가 있는지 (서명 기한 안의 캡처) */
  hasUnsigned(userId: string, issuedAfter: number): boolean;
  /** 서명하지 않은 캡처는 새 것으로 바뀐다. 서명한 캡처가 있으면 호출하지 않는다. */
  save(capture: CaptureRecord): void;
  /** 서명하지 않은 행에만 적용된다. 바뀐 행이 있으면 참. */
  markSigned(userId: string, month: string, at: number): boolean;
  listBefore(month: string): CaptureRecord[];
  deleteBefore(month: string): void;
  /** 카드가 바뀌었을 때: 그 사람의 캡처 행을 모두 지운다(파일은 호출한 쪽이 지운다). */
  deleteUser(userId: string): void;
}

export function createWelfareCaptureRepository(db: Db): WelfareCaptureRepository {
  return {
    find: (userId, month) => {
      const row = db
        .prepare('SELECT * FROM welfare_captures WHERE user_id = ? AND month = ?')
        .get(userId, month);
      return row ? toCapture(row) : null;
    },

    hasUnsigned: (userId, issuedAfter) =>
      db
        .prepare(
          `SELECT 1 AS found FROM welfare_captures
           WHERE user_id = ? AND signed_at IS NULL AND created_at > ? LIMIT 1`,
        )
        .get(userId, issuedAfter) !== undefined,

    save: (capture) => {
      db.prepare(
        `INSERT INTO welfare_captures (user_id, team_id, month, file_path, width, height, created_at, signed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT (user_id, month) DO UPDATE SET
           team_id = excluded.team_id, file_path = excluded.file_path, width = excluded.width,
           height = excluded.height, created_at = excluded.created_at
         WHERE welfare_captures.signed_at IS NULL`,
      ).run(
        capture.userId,
        capture.teamId,
        capture.month,
        capture.filePath,
        capture.width,
        capture.height,
        capture.createdAt,
      );
    },

    markSigned: (userId, month, at) =>
      Number(
        db
          .prepare(
            `UPDATE welfare_captures SET signed_at = ?
             WHERE user_id = ? AND month = ? AND signed_at IS NULL`,
          )
          .run(at, userId, month).changes,
      ) > 0,

    listBefore: (month) =>
      db.prepare('SELECT * FROM welfare_captures WHERE month < ?').all(month).map(toCapture),

    deleteBefore: (month) => {
      db.prepare('DELETE FROM welfare_captures WHERE month < ?').run(month);
    },

    deleteUser: (userId) => {
      db.prepare('DELETE FROM welfare_captures WHERE user_id = ?').run(userId);
    },
  };
}
