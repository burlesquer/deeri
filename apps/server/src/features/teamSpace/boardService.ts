import { randomUUID } from 'node:crypto';
import {
  TEAM_SPACE_LIMITS,
  type BoardCommentDto,
  type BoardCommentRequest,
  type BoardPageDto,
  type BoardPostDto,
  type BoardPostRequest,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import { authorLabelOf, toIso, viewerOf, type Viewer } from './access.js';
import type { BoardCounts, BoardRepository, CommentRecord, PostRecord } from './boardRepository.js';

export interface BoardService {
  /** 범위를 벗어난 쪽 번호는 마지막 쪽으로 맞춘다. */
  page(user: UserRecord, page: number): BoardPageDto;
  /** 글을 열면 읽은 것이 된다. 댓글의 isNew는 그 직전의 읽음 표시를 기준으로 한다. */
  open(user: UserRecord, postId: string): BoardPostDto;
  create(user: UserRecord, input: BoardPostRequest): BoardPostDto;
  /** 글쓴이만. 고쳐도 다시 안 읽음이 되지 않는다. */
  update(user: UserRecord, postId: string, input: BoardPostRequest): BoardPostDto;
  /** 글쓴이와 팀 관리자만 */
  remove(user: UserRecord, postId: string): { ok: true };
  /** 댓글을 달면 그 글을 지금까지 읽은 것이 된다. */
  addComment(user: UserRecord, postId: string, input: BoardCommentRequest): BoardPostDto;
  /** 댓글 쓴 사람과 팀 관리자만 */
  removeComment(user: UserRecord, postId: string, commentId: string): BoardPostDto;
  counts(viewer: Viewer): BoardCounts;
}

interface Deps {
  db: Db;
  board: BoardRepository;
  clock: Clock;
}

const COMMENTS_FULL = `댓글은 한 글에 ${TEAM_SPACE_LIMITS.commentsPerPostMax}개까지 달 수 있습니다.`;
const AUTHOR_ONLY = '글쓴이만 고칠 수 있습니다.';
const DELETE_FORBIDDEN = '글쓴이나 팀 관리자만 지울 수 있습니다.';
const COMMENT_DELETE_FORBIDDEN = '댓글 쓴 사람이나 팀 관리자만 지울 수 있습니다.';

export function createBoardService(deps: Deps): BoardService {
  const { db, board, clock } = deps;

  /** 다른 팀의 글은 없는 글과 똑같이 보인다. */
  const postIn = (viewer: Viewer, postId: string): PostRecord => {
    const post = board.findPost(postId);
    if (!post || post.teamId !== viewer.teamId) throw new AppError('BOARD_POST_NOT_FOUND');
    return post;
  };

  const toCommentDto = (viewer: Viewer, post: PostRecord, newSince: number, comment: CommentRecord): BoardCommentDto => {
    const mine = comment.authorId === viewer.userId;
    return {
      id: comment.id,
      authorId: comment.authorId,
      authorNickname: comment.authorNickname,
      character: comment.character,
      body: comment.body,
      createdAt: toIso(comment.createdAt),
      mine,
      canDelete: mine || viewer.isAdmin,
      isNew: post.authorId === viewer.userId && !mine && comment.createdAt > newSince,
    };
  };

  /**
   * 글을 보는 사람 기준으로 그린다. newSince: 이 시각 뒤에 남이 단 댓글을 isNew로 표시한다
   * (그 사람이 그 글을 마지막으로 연 때. 연 적이 없으면 글을 쓴 때).
   */
  const present = (viewer: Viewer, post: PostRecord, newSince: number): BoardPostDto => {
    const mine = post.authorId === viewer.userId;
    return {
      id: post.id,
      title: post.title,
      body: post.body,
      notice: post.notice,
      authorId: post.authorId,
      authorLabel: authorLabelOf({ nickname: post.authorNickname, name: post.authorName }),
      createdAt: toIso(post.createdAt),
      updatedAt: post.updatedAt === null ? null : toIso(post.updatedAt),
      mine,
      canEdit: mine,
      canDelete: mine || viewer.isAdmin,
      comments: board.listComments(post.id).map((comment) => toCommentDto(viewer, post, newSince, comment)),
    };
  };

  const lastRead = (viewer: Viewer, post: PostRecord): number => board.readAt(post.id, viewer.userId) ?? post.createdAt;

  /** 지금 읽음 표시를 기준으로 다시 그린다(읽음 표시는 바꾸지 않는다). */
  const presentNow = (viewer: Viewer, postId: string): BoardPostDto => {
    const post = postIn(viewer, postId);
    return present(viewer, post, lastRead(viewer, post));
  };

  return {
    page(user, requestedPage) {
      const viewer = viewerOf(user);
      const pageSize = TEAM_SPACE_LIMITS.postsPageSize;
      const total = board.countPosts(viewer.teamId);
      const pageCount = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requestedPage, pageCount);
      const items = board.listPage(viewer, { limit: pageSize, offset: (page - 1) * pageSize });
      return {
        items: items.map((item) => ({ ...item, createdAt: toIso(item.createdAt) })),
        total,
        page,
        pageSize,
        pageCount,
        ...board.counts(viewer),
      };
    },

    open(user, postId) {
      const viewer = viewerOf(user);
      return inTransaction(db, () => {
        const post = postIn(viewer, postId);
        const dto = present(viewer, post, lastRead(viewer, post));
        board.markRead(post.id, viewer.userId, clock());
        return dto;
      });
    },

    create(user, input) {
      const viewer = viewerOf(user);
      const id = randomUUID();
      inTransaction(db, () => {
        const now = clock();
        board.insertPost({ id, teamId: viewer.teamId, authorId: viewer.userId, createdAt: now, ...input });
        // 내가 쓴 글은 쓸 때 읽은 것으로 친다(새 댓글의 기준).
        board.markRead(id, viewer.userId, now);
      });
      return presentNow(viewer, id);
    },

    update(user, postId, input) {
      const viewer = viewerOf(user);
      const post = postIn(viewer, postId);
      if (post.authorId !== viewer.userId) throw new AppError('FORBIDDEN', AUTHOR_ONLY);
      board.updatePost(post.id, input, clock());
      return presentNow(viewer, post.id);
    },

    remove(user, postId) {
      const viewer = viewerOf(user);
      const post = postIn(viewer, postId);
      if (post.authorId !== viewer.userId && !viewer.isAdmin) throw new AppError('FORBIDDEN', DELETE_FORBIDDEN);
      board.deletePost(post.id);
      return { ok: true };
    },

    addComment(user, postId, input) {
      const viewer = viewerOf(user);
      return inTransaction(db, () => {
        const post = postIn(viewer, postId);
        if (board.countComments(post.id) >= TEAM_SPACE_LIMITS.commentsPerPostMax) {
          throw new AppError('VALIDATION', COMMENTS_FULL);
        }
        const now = clock();
        const newSince = lastRead(viewer, post);
        board.insertComment({ id: randomUUID(), postId: post.id, authorId: viewer.userId, body: input.body, createdAt: now });
        board.markRead(post.id, viewer.userId, now);
        // 방금 화면에 있던 새 댓글 표시가 답글을 다는 순간 사라지지 않도록 직전 기준으로 그린다.
        return present(viewer, post, newSince);
      });
    },

    removeComment(user, postId, commentId) {
      const viewer = viewerOf(user);
      const post = postIn(viewer, postId);
      const comment = board.findComment(commentId);
      if (!comment || comment.postId !== post.id) throw new AppError('BOARD_COMMENT_NOT_FOUND');
      if (comment.authorId !== viewer.userId && !viewer.isAdmin) {
        throw new AppError('FORBIDDEN', COMMENT_DELETE_FORBIDDEN);
      }
      board.deleteComment(comment.id);
      return presentNow(viewer, post.id);
    },

    counts: (viewer) => board.counts(viewer),
  };
}
