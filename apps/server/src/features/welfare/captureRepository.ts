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
  /** 서명을 그림에 그려 넣던 때(0.1.21까지)에 서명한 시각. 그 캡처는 원본이 없어, 새로 서명받을 때 PC가 다시 받아 온다. 그 뒤의 서명은 취합에 남는다. */
  signedAt: number | null;
}

export type NewCapture = Omit<CaptureRecord, 'signedAt'>;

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
  /** 있던 캡처는 새 것으로 바뀌고, 그림에 새긴 예전 서명도 함께 없어진다. 바꾸면 안 되는 캡처는 부르는 쪽이 거른다. */
  save(capture: NewCapture): void;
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

    save: (capture) => {
      db.prepare(
        `INSERT INTO welfare_captures (user_id, team_id, month, file_path, width, height, created_at, signed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT (user_id, month) DO UPDATE SET
           team_id = excluded.team_id, file_path = excluded.file_path, width = excluded.width,
           height = excluded.height, created_at = excluded.created_at, signed_at = NULL`,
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
