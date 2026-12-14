import { clientOsSchema, type ClientOs, type FeedbackAuthor, type FeedbackSenderDto } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';

/** 타래 한 건과 그 요약. userId는 서버 안에서만 쓴다: 운영자용 응답에는 sender만 넣는다. */
export interface FeedbackRecord {
  id: string;
  userId: string;
  /** 보낸 사람의 지금 닉네임·이름·팀 */
  sender: FeedbackSenderDto;
  os: ClientOs;
  createdAt: number;
  /** 운영자 / 보낸 사람이 마지막으로 열었을 때의 마지막 글 번호. 연 적이 없으면 null */
  operatorSeenMessageId: number | null;
  userSeenMessageId: number | null;
  /** 첫 글 */
  preview: string;
  messageCount: number;
  lastUserMessageId: number;
  lastOperatorMessageId: number;
}

export interface FeedbackMessageRecord {
  id: number;
  author: FeedbackAuthor;
  body: string;
  createdAt: number;
}

interface PageRange {
  limit: number;
  offset: number;
}

export interface FeedbackRepository {
  find(id: string): FeedbackRecord | null;
  /** 새로 받은 것 먼저 */
  listPage(page: PageRange): FeedbackRecord[];
  /** newCount: 운영자가 아직 보지 않은 보낸 사람의 글이 있는 타래 수 */
  counts(): { total: number; newCount: number };
  /** 그 사람의 타래. 최근에 글이 달린 것 먼저 */
  listPageByUser(userId: string, page: PageRange): FeedbackRecord[];
  /** unreadCount: 그 사람이 아직 읽지 않은 운영자의 글이 있는 타래 수 */
  countsByUser(userId: string): { total: number; unreadCount: number };
  /** 쓴 순서대로 */
  messages(feedbackId: string): FeedbackMessageRecord[];
  insert(feedback: { id: string; userId: string; os: ClientOs; createdAt: number }): void;
  addMessage(message: { feedbackId: string; author: FeedbackAuthor; body: string; createdAt: number }): void;
  /** 지금까지의 글을 그 쪽이 본 것으로 한다. */
  markSeen(id: string, by: FeedbackAuthor): void;
  /** 글은 ON DELETE CASCADE로 함께 지워진다. */
  delete(id: string): void;
  /** 그 타래의 글 하나만 지운다. 글 번호는 다시 쓰이지 않으므로(AUTOINCREMENT) 읽음 표시는 그대로 맞는다. */
  deleteMessage(feedbackId: string, messageId: number): void;
}

const lastId = (author: FeedbackAuthor): string =>
  `(SELECT COALESCE(MAX(m.id), 0) FROM feedback_messages m WHERE m.feedback_id = f.id AND m.author = '${author}')`;

/** 타래(f)에 보낸 사람, 첫 글, 글 수, 양쪽의 마지막 글 번호를 붙인다. */
const SUMMARY = `
  SELECT f.*, u.nickname AS sender_nickname, u.name AS sender_name,
         t.department AS sender_team_department, t.name AS sender_team_name,
         (SELECT m.body FROM feedback_messages m WHERE m.feedback_id = f.id ORDER BY m.id ASC LIMIT 1) AS preview,
         (SELECT COUNT(*) FROM feedback_messages m WHERE m.feedback_id = f.id) AS message_count,
         ${lastId('user')} AS last_user_message_id,
         ${lastId('operator')} AS last_operator_message_id
  FROM feedback f JOIN users u ON u.id = f.user_id LEFT JOIN teams t ON t.id = u.team_id`;
const NEW_FOR_OPERATOR = `${lastId('user')} > COALESCE(f.operator_seen_message_id, 0)`;
const NEW_FOR_USER = `${lastId('operator')} > COALESCE(f.user_seen_message_id, 0)`;
const SEEN_COLUMN = { user: 'user_seen_message_id', operator: 'operator_seen_message_id' } as const;

function toFeedback(row: Row): FeedbackRecord {
  const teamName = nullableText(row, 'sender_team_name');
  return {
    id: text(row, 'id'),
    userId: text(row, 'user_id'),
    sender: {
      nickname: text(row, 'sender_nickname'),
      name: nullableText(row, 'sender_name'),
      team: teamName === null ? null : { department: nullableText(row, 'sender_team_department') ?? '', name: teamName },
    },
    os: clientOsSchema.parse(text(row, 'os')),
    createdAt: integer(row, 'created_at'),
    operatorSeenMessageId: nullableInteger(row, 'operator_seen_message_id'),
    userSeenMessageId: nullableInteger(row, 'user_seen_message_id'),
    preview: nullableText(row, 'preview') ?? '',
    messageCount: integer(row, 'message_count'),
    lastUserMessageId: integer(row, 'last_user_message_id'),
    lastOperatorMessageId: integer(row, 'last_operator_message_id'),
  };
}

export function createFeedbackRepository(db: Db): FeedbackRepository {
  const countOf = (condition: string, where: string, ...params: string[]): { total: number; marked: number } => {
    const row = db
      .prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(${condition}), 0) AS marked FROM feedback f ${where}`)
      .get(...params);
    return { total: row ? integer(row, 'total') : 0, marked: row ? integer(row, 'marked') : 0 };
  };

  return {
    find: (id) => {
      const row = db.prepare(`${SUMMARY} WHERE f.id = ?`).get(id);
      return row ? toFeedback(row) : null;
    },

    listPage: ({ limit, offset }) =>
      db.prepare(`${SUMMARY} ORDER BY f.rowid DESC LIMIT ? OFFSET ?`).all(limit, offset).map(toFeedback),

    counts: () => {
      const { total, marked } = countOf(NEW_FOR_OPERATOR, '');
      return { total, newCount: marked };
    },

    listPageByUser: (userId, { limit, offset }) =>
      db
        .prepare(
          `${SUMMARY} WHERE f.user_id = ?
           ORDER BY MAX(last_user_message_id, last_operator_message_id) DESC LIMIT ? OFFSET ?`,
        )
        .all(userId, limit, offset)
        .map(toFeedback),

    countsByUser: (userId) => {
      const { total, marked } = countOf(NEW_FOR_USER, 'WHERE f.user_id = ?', userId);
      return { total, unreadCount: marked };
    },

    messages: (feedbackId) =>
      db
        .prepare('SELECT id, author, body, created_at FROM feedback_messages WHERE feedback_id = ? ORDER BY id ASC')
        .all(feedbackId)
        .map((row) => ({
          id: integer(row, 'id'),
          author: text(row, 'author') === 'operator' ? ('operator' as const) : ('user' as const),
          body: text(row, 'body'),
          createdAt: integer(row, 'created_at'),
        })),

    insert: (feedback) => {
      db.prepare('INSERT INTO feedback (id, user_id, os, created_at) VALUES (?, ?, ?, ?)').run(
        feedback.id,
        feedback.userId,
        feedback.os,
        feedback.createdAt,
      );
    },

    addMessage: (message) => {
      db.prepare('INSERT INTO feedback_messages (feedback_id, author, body, created_at) VALUES (?, ?, ?, ?)').run(
        message.feedbackId,
        message.author,
        message.body,
        message.createdAt,
      );
    },

    markSeen: (id, by) => {
      db.prepare(
        `UPDATE feedback SET ${SEEN_COLUMN[by]} =
           (SELECT COALESCE(MAX(m.id), 0) FROM feedback_messages m WHERE m.feedback_id = feedback.id)
         WHERE id = ?`,
      ).run(id);
    },

    delete: (id) => {
      db.prepare('DELETE FROM feedback WHERE id = ?').run(id);
    },

    deleteMessage: (feedbackId, messageId) => {
      db.prepare('DELETE FROM feedback_messages WHERE feedback_id = ? AND id = ?').run(feedbackId, messageId);
    },
  };
}
