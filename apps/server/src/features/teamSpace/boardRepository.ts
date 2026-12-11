import { characterSchema, type Character } from '@deeri/shared';
import type { Db } from '../../db/connection.js';
import { integer, nullableInteger, nullableText, text, type Row } from '../../db/row.js';
import type { Viewer } from './access.js';

export interface PostFields {
  title: string;
  body: string;
  notice: boolean;
}

export interface PostRecord extends PostFields {
  id: string;
  teamId: string;
  authorId: string;
  authorNickname: string;
  authorName: string | null;
  createdAt: number;
  updatedAt: number | null;
}

/** 목록 한 줄. 안 읽음·새 댓글은 보는 사람 기준이다. */
export interface PostSummaryRecord {
  id: string;
  title: string;
  notice: boolean;
  authorId: string;
  authorNickname: string;
  createdAt: number;
  commentCount: number;
  unread: boolean;
  newComments: boolean;
}

export interface CommentRecord {
  id: string;
  postId: string;
  authorId: string;
  authorNickname: string;
  character: Character;
  body: string;
  createdAt: number;
}

export interface BoardCounts {
  unreadPosts: number;
  newCommentPosts: number;
}

export interface BoardRepository {
  findPost(id: string): PostRecord | null;
  /** 공지 먼저(최신순), 그다음 나머지(최신순) */
  listPage(viewer: Viewer, page: { limit: number; offset: number }): PostSummaryRecord[];
  countPosts(teamId: string): number;
  counts(viewer: Viewer): BoardCounts;
  insertPost(post: { id: string; teamId: string; authorId: string; createdAt: number } & PostFields): void;
  updatePost(id: string, fields: PostFields, updatedAt: number): void;
  /** 댓글·읽음 표시는 ON DELETE CASCADE로 함께 지워진다. */
  deletePost(id: string): void;

  /** 오래된 것 먼저 */
  listComments(postId: string): CommentRecord[];
  findComment(id: string): CommentRecord | null;
  countComments(postId: string): number;
  insertComment(comment: { id: string; postId: string; authorId: string; body: string; createdAt: number }): void;
  deleteComment(id: string): void;

  readAt(postId: string, userId: string): number | null;
  markRead(postId: string, userId: string, at: number): void;

  /** 그 사람이 그 팀 글에 남긴 읽음 표시를 지운다(글·댓글은 남는다). */
  removeReadMarks(userId: string, teamId: string): void;
  removeTeam(teamId: string): void;
}

function toPost(row: Row): PostRecord {
  return {
    id: text(row, 'id'),
    teamId: text(row, 'team_id'),
    authorId: text(row, 'author_user_id'),
    authorNickname: text(row, 'author_nickname'),
    authorName: nullableText(row, 'author_name'),
    title: text(row, 'title'),
    body: text(row, 'body'),
    notice: integer(row, 'notice') === 1,
    createdAt: integer(row, 'created_at'),
    updatedAt: nullableInteger(row, 'updated_at'),
  };
}

function toSummary(row: Row): PostSummaryRecord {
  return {
    id: text(row, 'id'),
    title: text(row, 'title'),
    notice: integer(row, 'notice') === 1,
    authorId: text(row, 'author_user_id'),
    authorNickname: text(row, 'author_nickname'),
    createdAt: integer(row, 'created_at'),
    commentCount: integer(row, 'comment_count'),
    unread: integer(row, 'unread') === 1,
    newComments: integer(row, 'new_comments') === 1,
  };
}

function toComment(row: Row): CommentRecord {
  return {
    id: text(row, 'id'),
    postId: text(row, 'post_id'),
    authorId: text(row, 'author_user_id'),
    authorNickname: text(row, 'author_nickname'),
    character: characterSchema.parse(JSON.parse(text(row, 'author_character'))),
    body: text(row, 'body'),
    createdAt: integer(row, 'created_at'),
  };
}

/** 보는 사람(:me)의 읽음 표시(r)를 붙인 그 팀(:team)의 글(p) */
const VIEWED_POSTS = `
  FROM board_posts p
  LEFT JOIN board_post_reads r ON r.post_id = p.id AND r.user_id = :me
  WHERE p.team_id = :team`;

/** 남이 썼고, 내가 팀에 들어온(:joined) 뒤에 올라왔고, 아직 열어 보지 않았다. */
const UNREAD = `(p.author_user_id <> :me AND p.created_at > :joined AND r.read_at IS NULL)`;

/** 내가 썼고, 내가 마지막으로 연 뒤(연 적이 없으면 쓴 때 뒤)에 남이 댓글을 달았다. */
const NEW_COMMENTS = `(p.author_user_id = :me AND EXISTS (
  SELECT 1 FROM board_comments c
  WHERE c.post_id = p.id AND c.author_user_id <> :me AND c.created_at > COALESCE(r.read_at, p.created_at)
))`;

const viewerParams = (viewer: Viewer) => ({ me: viewer.userId, team: viewer.teamId, joined: viewer.joinedAt });

export function createBoardRepository(db: Db): BoardRepository {
  return {
    findPost: (id) => {
      const row = db
        .prepare(
          `SELECT p.*, u.nickname AS author_nickname, u.name AS author_name
           FROM board_posts p JOIN users u ON u.id = p.author_user_id WHERE p.id = ?`,
        )
        .get(id);
      return row ? toPost(row) : null;
    },

    listPage: (viewer, { limit, offset }) =>
      db
        .prepare(
          `SELECT p.id, p.title, p.notice, p.author_user_id, p.created_at,
                  (SELECT u.nickname FROM users u WHERE u.id = p.author_user_id) AS author_nickname,
                  (SELECT COUNT(*) FROM board_comments c WHERE c.post_id = p.id) AS comment_count,
                  ${UNREAD} AS unread, ${NEW_COMMENTS} AS new_comments
           ${VIEWED_POSTS}
           ORDER BY p.notice DESC, p.created_at DESC, p.rowid DESC
           LIMIT :limit OFFSET :offset`,
        )
        .all({ ...viewerParams(viewer), limit, offset })
        .map(toSummary),

    countPosts: (teamId) => {
      const row = db.prepare('SELECT COUNT(*) AS n FROM board_posts WHERE team_id = ?').get(teamId);
      return row ? integer(row, 'n') : 0;
    },

    counts: (viewer) => {
      const row = db
        .prepare(
          `SELECT COALESCE(SUM(${UNREAD}), 0) AS unread_posts, COALESCE(SUM(${NEW_COMMENTS}), 0) AS new_comment_posts
           ${VIEWED_POSTS}`,
        )
        .get(viewerParams(viewer));
      return {
        unreadPosts: row ? integer(row, 'unread_posts') : 0,
        newCommentPosts: row ? integer(row, 'new_comment_posts') : 0,
      };
    },

    insertPost: (post) => {
      db.prepare(
        `INSERT INTO board_posts (id, team_id, author_user_id, title, body, notice, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(post.id, post.teamId, post.authorId, post.title, post.body, post.notice ? 1 : 0, post.createdAt);
    },

    updatePost: (id, fields, updatedAt) => {
      db.prepare('UPDATE board_posts SET title = ?, body = ?, notice = ?, updated_at = ? WHERE id = ?').run(
        fields.title,
        fields.body,
        fields.notice ? 1 : 0,
        updatedAt,
        id,
      );
    },

    deletePost: (id) => {
      db.prepare('DELETE FROM board_posts WHERE id = ?').run(id);
    },

    listComments: (postId) =>
      db
        .prepare(
          `SELECT c.*, u.nickname AS author_nickname, u.character AS author_character
           FROM board_comments c JOIN users u ON u.id = c.author_user_id
           WHERE c.post_id = ? ORDER BY c.created_at ASC, c.rowid ASC`,
        )
        .all(postId)
        .map(toComment),

    findComment: (id) => {
      const row = db
        .prepare(
          `SELECT c.*, u.nickname AS author_nickname, u.character AS author_character
           FROM board_comments c JOIN users u ON u.id = c.author_user_id WHERE c.id = ?`,
        )
        .get(id);
      return row ? toComment(row) : null;
    },

    countComments: (postId) => {
      const row = db.prepare('SELECT COUNT(*) AS n FROM board_comments WHERE post_id = ?').get(postId);
      return row ? integer(row, 'n') : 0;
    },

    insertComment: (comment) => {
      db.prepare(
        'INSERT INTO board_comments (id, post_id, author_user_id, body, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(comment.id, comment.postId, comment.authorId, comment.body, comment.createdAt);
    },

    deleteComment: (id) => {
      db.prepare('DELETE FROM board_comments WHERE id = ?').run(id);
    },

    readAt: (postId, userId) => {
      const row = db.prepare('SELECT read_at FROM board_post_reads WHERE post_id = ? AND user_id = ?').get(postId, userId);
      return row ? integer(row, 'read_at') : null;
    },

    markRead: (postId, userId, at) => {
      db.prepare(
        `INSERT INTO board_post_reads (post_id, user_id, read_at) VALUES (?, ?, ?)
         ON CONFLICT (post_id, user_id) DO UPDATE SET read_at = MAX(read_at, excluded.read_at)`,
      ).run(postId, userId, at);
    },

    // 내 글의 읽음 표시는 남긴다: 글이 팀에 남으므로, 같은 팀에 다시 들어왔을 때 예전 댓글이 새 댓글로 보이지 않게 한다.
    removeReadMarks: (userId, teamId) => {
      db.prepare(
        `DELETE FROM board_post_reads
         WHERE user_id = ?
           AND post_id IN (SELECT id FROM board_posts WHERE team_id = ? AND author_user_id <> ?)`,
      ).run(userId, teamId, userId);
    },

    removeTeam: (teamId) => {
      // 댓글과 읽음 표시는 글을 따라 CASCADE로 지워진다.
      db.prepare('DELETE FROM board_posts WHERE team_id = ?').run(teamId);
    },
  };
}
