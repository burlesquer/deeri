import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, text, type Row } from '../../db/row.js';

export interface NoticeFields {
  body: string;
}

export interface NoticeRecord extends NoticeFields {
  id: string;
  createdAt: number;
  updatedAt: number;
  withdrawnAt: number | null;
}

export interface ActiveNoticeRecord extends NoticeRecord {
  unread: boolean;
}

export interface NoticeRepository {
  find(id: string): NoticeRecord | null;
  /** 새로 쓴 것 먼저 */
  listPage(page: { limit: number; offset: number }): NoticeRecord[];
  count(): number;
  /** 게시 중인(내리지 않은) 공지. 새로 올리거나 고친 것 먼저. 읽음은 보는 사람 기준이다. */
  listActive(userId: string, limit: number): ActiveNoticeRecord[];
  insert(notice: { id: string; createdAt: number } & NoticeFields): void;
  /** 내용을 바꾼다. 내림은 풀린다. */
  update(id: string, fields: NoticeFields, updatedAt: number): void;
  withdraw(id: string, at: number): void;
  /** 읽음 표시는 ON DELETE CASCADE로 함께 지워진다. */
  delete(id: string): void;
  markRead(userId: string, noticeIds: readonly string[], at: number): void;
  clearReads(noticeId: string): void;
}

function toNotice(row: Row): NoticeRecord {
  return {
    id: text(row, 'id'),
    body: text(row, 'body'),
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
    withdrawnAt: nullableInteger(row, 'withdrawn_at'),
  };
}

export function createNoticeRepository(db: Db): NoticeRepository {
  return {
    find: (id) => {
      const row = db.prepare('SELECT * FROM notices WHERE id = ?').get(id);
      return row ? toNotice(row) : null;
    },

    listPage: ({ limit, offset }) =>
      db
        .prepare('SELECT * FROM notices ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?')
        .all(limit, offset)
        .map(toNotice),

    count: () => {
      const row = db.prepare('SELECT COUNT(*) AS n FROM notices').get();
      return row ? integer(row, 'n') : 0;
    },

    listActive: (userId, limit) =>
      db
        .prepare(
          `SELECT n.*, (r.read_at IS NULL) AS unread
           FROM notices n LEFT JOIN notice_reads r ON r.notice_id = n.id AND r.user_id = :user
           WHERE n.withdrawn_at IS NULL
           ORDER BY n.updated_at DESC, n.rowid DESC LIMIT :limit`,
        )
        .all({ user: userId, limit })
        .map((row) => ({ ...toNotice(row), unread: integer(row, 'unread') === 1 })),

    insert: (notice) => {
      db.prepare('INSERT INTO notices (id, body, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
        notice.id,
        notice.body,
        notice.createdAt,
        notice.createdAt,
      );
    },

    update: (id, fields, updatedAt) => {
      db.prepare('UPDATE notices SET body = ?, updated_at = ?, withdrawn_at = NULL WHERE id = ?').run(
        fields.body,
        updatedAt,
        id,
      );
    },

    withdraw: (id, at) => {
      db.prepare('UPDATE notices SET withdrawn_at = ?, updated_at = ? WHERE id = ?').run(at, at, id);
    },

    delete: (id) => {
      db.prepare('DELETE FROM notices WHERE id = ?').run(id);
    },

    markRead: (userId, noticeIds, at) => {
      const insert = db.prepare('INSERT OR IGNORE INTO notice_reads (user_id, notice_id, read_at) VALUES (?, ?, ?)');
      for (const noticeId of noticeIds) insert.run(userId, noticeId, at);
    },

    clearReads: (noticeId) => {
      db.prepare('DELETE FROM notice_reads WHERE notice_id = ?').run(noticeId);
    },
  };
}
