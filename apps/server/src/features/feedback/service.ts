import { randomUUID } from 'node:crypto';
import {
  OPERATOR_LIMITS,
  type FeedbackCreateRequest,
  type FeedbackMessageDto,
  type MyFeedbackMessageDeleteDto,
  type MyFeedbackPageDto,
  type MyFeedbackStatus,
  type MyFeedbackThreadDto,
  type OperatorFeedbackMessageDeleteDto,
  type OperatorFeedbackPageDto,
  type OperatorFeedbackStatus,
  type OperatorFeedbackSummaryDto,
  type OperatorFeedbackThreadDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import { pageWindow } from '../../lib/paging.js';
import type { OperatorLog } from '../operator/log.js';
import type { FeedbackRecord, FeedbackRepository } from './repository.js';
import type { FeedbackSendLimiter } from './sendLimiter.js';

export interface FeedbackService {
  // ---- 보낸 사람: 모두 자기 타래만 다룬다(남의 것은 없는 것과 같다) ----
  unreadCount(userId: string): number;
  mine(userId: string, requestedPage: number): MyFeedbackPageDto;
  send(userId: string, input: FeedbackCreateRequest): MyFeedbackThreadDto;
  /** 타래를 연다: 그 답글들을 읽은 것이 된다. 응답의 상태와 unread는 열기 전의 것이다. */
  openMine(userId: string, id: string): MyFeedbackThreadDto;
  append(userId: string, id: string, body: string): MyFeedbackThreadDto;
  removeMine(userId: string, id: string): { ok: true };
  /** 내 글 하나를 지운다. 뒤에 운영자의 글이 없는 내 글만이다. 마지막 남은 글이었으면 타래도 지운다. */
  removeMyMessage(userId: string, id: string, messageId: number): MyFeedbackMessageDeleteDto;
  // ---- 운영자 (라우트가 확인한다). 응답에 보낸 사람의 닉네임·이름·팀이 들어간다 ----
  page(requestedPage: number): OperatorFeedbackPageDto;
  /** 타래를 연다: 그때까지의 글을 본 것이 된다. */
  open(id: string): OperatorFeedbackThreadDto;
  reply(id: string, body: string): OperatorFeedbackThreadDto;
  removeByOperator(id: string): { ok: true };
  /** 운영자의 글 하나를 지운다. 운영자의 글이면 뒤에 보낸 사람의 글이 있어도 지운다. */
  removeOperatorMessage(id: string, messageId: number): OperatorFeedbackMessageDeleteDto;
}

interface Deps {
  db: Db;
  feedback: FeedbackRepository;
  limiter: FeedbackSendLimiter;
  log: OperatorLog;
  clock: Clock;
}

const NOT_FOUND = '의견을 찾을 수 없습니다. 지워진 의견일 수 있습니다.';
const MESSAGE_NOT_FOUND = '글을 찾을 수 없습니다. 이미 지워진 글일 수 있습니다.';
const NOT_MY_MESSAGE = '내가 쓴 글만 지울 수 있습니다.';
const MESSAGE_ANSWERED = '답글이 달린 글은 지울 수 없습니다.';
const THREAD_FULL = `한 의견에는 글을 ${OPERATOR_LIMITS.feedbackMessagesMax}개까지 쓸 수 있습니다. 새 의견으로 보내 주세요.`;
const toIso = (ms: number): string => new Date(ms).toISOString();

export function operatorFeedbackStatus(thread: FeedbackRecord): OperatorFeedbackStatus {
  if (thread.operatorSeenMessageId === null) return 'new';
  if (thread.lastUserMessageId > thread.operatorSeenMessageId) return 'updated';
  return thread.lastOperatorMessageId > thread.lastUserMessageId ? 'replied' : 'seen';
}

export function myFeedbackStatus(thread: FeedbackRecord): MyFeedbackStatus {
  if (thread.lastOperatorMessageId > (thread.userSeenMessageId ?? 0)) return 'new-reply';
  if (thread.lastOperatorMessageId > 0) return 'replied';
  return thread.operatorSeenMessageId === null ? 'received' : 'seen';
}

/** 보낸 사람이 지울 수 있는 글: 자기 글이고, 그 뒤에 운영자의 글이 없다(아직 답을 받지 않았다). */
export function isDeletableMessage(thread: FeedbackRecord, message: Pick<FeedbackMessageDto, 'id' | 'author'>): boolean {
  return message.author === 'user' && message.id > thread.lastOperatorMessageId;
}

export function createFeedbackService(deps: Deps): FeedbackService {
  const { db, feedback, limiter, log, clock } = deps;

  const messagesOf = (id: string): FeedbackMessageDto[] =>
    feedback.messages(id).map((message) => ({ ...message, createdAt: toIso(message.createdAt) }));

  const existing = (id: string): FeedbackRecord => {
    const found = feedback.find(id);
    if (!found) throw new AppError('NOT_FOUND', NOT_FOUND);
    return found;
  };

  /** 남의 타래는 없는 타래와 똑같이 보인다. */
  const mineOf = (userId: string, id: string): FeedbackRecord => {
    const found = existing(id);
    if (found.userId !== userId) throw new AppError('NOT_FOUND', NOT_FOUND);
    return found;
  };

  // 운영자용 모양: 필드를 하나씩 골라 담는다. 보낸 사람은 sender(닉네임·이름·팀)뿐이고 userId는 넣지 않는다.
  const toSummaryDto = (thread: FeedbackRecord): OperatorFeedbackSummaryDto => ({
    id: thread.id,
    sender: thread.sender,
    preview: thread.preview,
    os: thread.os,
    createdAt: toIso(thread.createdAt),
    status: operatorFeedbackStatus(thread),
    messageCount: thread.messageCount,
  });

  const operatorThread = (id: string): OperatorFeedbackThreadDto => {
    const thread = existing(id);
    return {
      id: thread.id,
      sender: thread.sender,
      os: thread.os,
      createdAt: toIso(thread.createdAt),
      status: operatorFeedbackStatus(thread),
      messages: messagesOf(id).map((message) => ({ ...message, deletable: message.author === 'operator' })),
    };
  };

  /** 보낸 사람에게 그린다. 읽음 표시는 이 타래를 마지막으로 열었을 때(thread에 든 값)를 기준으로 한다. */
  const myThread = (thread: FeedbackRecord): MyFeedbackThreadDto => {
    const readUpTo = thread.userSeenMessageId ?? 0;
    return {
      id: thread.id,
      os: thread.os,
      createdAt: toIso(thread.createdAt),
      status: myFeedbackStatus(thread),
      messages: messagesOf(thread.id).map((message) => ({
        ...message,
        unread: message.author === 'operator' && message.id > readUpTo,
        deletable: isDeletableMessage(thread, message),
      })),
    };
  };

  const assertRoom = (thread: FeedbackRecord): void => {
    if (thread.messageCount >= OPERATOR_LIMITS.feedbackMessagesMax) throw new AppError('VALIDATION', THREAD_FULL);
  };

  return {
    unreadCount: (userId) => feedback.countsByUser(userId).unreadCount,

    mine(userId, requestedPage) {
      const { total, unreadCount } = feedback.countsByUser(userId);
      const window = pageWindow(total, requestedPage, OPERATOR_LIMITS.myFeedbackPageSize);
      const { page, pageSize, pageCount } = window;
      const items = feedback.listPageByUser(userId, window).map((thread) => ({
        id: thread.id,
        preview: thread.preview,
        os: thread.os,
        createdAt: toIso(thread.createdAt),
        status: myFeedbackStatus(thread),
        messageCount: thread.messageCount,
      }));
      return { items, total, unreadCount, page, pageSize, pageCount };
    },

    send(userId, input) {
      limiter.spend(userId);
      const id = randomUUID();
      inTransaction(db, () => {
        const now = clock();
        feedback.insert({ id, userId, os: input.os, createdAt: now });
        feedback.addMessage({ feedbackId: id, author: 'user', body: input.body, createdAt: now });
        feedback.markSeen(id, 'user');
      });
      return myThread(existing(id));
    },

    openMine(userId, id) {
      const thread = mineOf(userId, id);
      feedback.markSeen(id, 'user');
      return myThread(thread);
    },

    append(userId, id, body) {
      const before = mineOf(userId, id);
      assertRoom(before);
      limiter.spend(userId);
      inTransaction(db, () => {
        feedback.addMessage({ feedbackId: id, author: 'user', body, createdAt: clock() });
        // 글을 쓰는 사람은 그 타래를 보고 있다.
        feedback.markSeen(id, 'user');
      });
      // 화면에 있던 「새 답글」 표시가 글을 보내는 순간 사라지지 않게, 읽음은 직전 기준으로 그린다.
      return myThread({ ...existing(id), userSeenMessageId: before.userSeenMessageId });
    },

    removeMine(userId, id) {
      feedback.delete(mineOf(userId, id).id);
      return { ok: true };
    },

    removeMyMessage(userId, id, messageId) {
      return inTransaction(db, () => {
        const thread = mineOf(userId, id);
        const message = feedback.messages(id).find((item) => item.id === messageId);
        if (!message) throw new AppError('NOT_FOUND', MESSAGE_NOT_FOUND);
        if (message.author !== 'user') throw new AppError('VALIDATION', NOT_MY_MESSAGE);
        if (!isDeletableMessage(thread, message)) throw new AppError('VALIDATION', MESSAGE_ANSWERED);
        if (thread.messageCount <= 1) {
          feedback.delete(id);
          return { thread: null };
        }
        feedback.deleteMessage(id, messageId);
        // 읽음 표시는 건드리지 않는다: 지운 뒤의 타래를 지금까지 읽은 데를 기준으로 그린다.
        return { thread: myThread(existing(id)) };
      });
    },

    page(requestedPage) {
      const { total, newCount } = feedback.counts();
      const window = pageWindow(total, requestedPage, OPERATOR_LIMITS.feedbackPageSize);
      const { page, pageSize, pageCount } = window;
      return { items: feedback.listPage(window).map(toSummaryDto), total, newCount, page, pageSize, pageCount };
    },

    open(id) {
      existing(id);
      feedback.markSeen(id, 'operator');
      return operatorThread(id);
    },

    reply(id, body) {
      const thread = existing(id);
      assertRoom(thread);
      inTransaction(db, () => {
        const now = clock();
        feedback.addMessage({ feedbackId: id, author: 'operator', body, createdAt: now });
        feedback.markSeen(id, 'operator');
        log.append('feedback.reply', id, now);
      });
      return operatorThread(id);
    },

    removeByOperator(id) {
      inTransaction(db, () => {
        existing(id);
        feedback.delete(id);
        log.append('feedback.delete', id, clock());
      });
      return { ok: true };
    },

    removeOperatorMessage(id, messageId) {
      inTransaction(db, () => {
        existing(id);
        const message = feedback.messages(id).find((item) => item.id === messageId);
        if (!message) throw new AppError('NOT_FOUND', MESSAGE_NOT_FOUND);
        if (message.author !== 'operator') throw new AppError('VALIDATION', NOT_MY_MESSAGE);
        // 읽음 표시는 건드리지 않는다: 양쪽의 상태는 남은 글의 번호로 다시 정해진다.
        feedback.deleteMessage(id, messageId);
        log.append('feedback.message-delete', id, clock());
      });
      // 첫 글은 보낸 사람의 것이라 타래는 남는다. 그새 타래가 지워졌으면 여기서 NOT_FOUND가 된다.
      return { thread: operatorThread(id) };
    },
  };
}
