import { randomUUID } from 'node:crypto';
import {
  OPERATOR_LIMITS,
  type NoticeListDto,
  type NoticeRequest,
  type OperatorNoticeDto,
  type OperatorNoticePageDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import { pageWindow } from '../../lib/paging.js';
import type { OperatorLog } from '../operator/log.js';
import type { NoticeRecord, NoticeRepository } from './repository.js';

export interface NoticeService {
  /** 게시 중인 공지와 내가 안 읽은 수 */
  active(userId: string): NoticeListDto;
  /** 지금 게시 중인 공지를 모두 읽은 것으로 한다. 0.1.13 앱만 부른다: 지금 앱은 연 공지 하나씩 알린다. */
  markSeen(userId: string): { ok: true };
  /** 게시 중인 공지 하나를 읽은 것으로 한다. 없거나 내린 공지면 NOT_FOUND */
  markOneSeen(userId: string, id: string): { ok: true };
  // ---- 아래는 운영자만 (라우트가 확인한다) ----
  page(requestedPage: number): OperatorNoticePageDto;
  create(operatorUserId: string, input: NoticeRequest): OperatorNoticeDto;
  /** 게시 중인 공지만 고친다(읽음은 그대로 둔다). 내린 공지는 VALIDATION: 지울 수만 있다. */
  update(id: string, input: NoticeRequest): OperatorNoticeDto;
  withdraw(id: string): OperatorNoticeDto;
  /** 내린 공지만 지운다. 게시 중인 공지는 먼저 내려야 한다. */
  remove(id: string): { ok: true };
}

interface Deps {
  db: Db;
  notices: NoticeRepository;
  log: OperatorLog;
  clock: Clock;
}

const NOT_FOUND = '공지를 찾을 수 없습니다.';
const ALREADY_WITHDRAWN = '이미 내린 공지입니다.';
const EDIT_WITHDRAWN = '내린 공지는 고칠 수 없습니다.';
const DELETE_NEEDS_WITHDRAW = '사용자에게 보이고 있습니다. 삭제하려면 먼저 내려야 합니다.';

const toIso = (ms: number): string => new Date(ms).toISOString();

export function createNoticeService({ db, notices, log, clock }: Deps): NoticeService {
  const present = (notice: NoticeRecord): OperatorNoticeDto => ({
    id: notice.id,
    title: notice.title,
    body: notice.body,
    status: notice.withdrawnAt === null ? 'active' : 'withdrawn',
    createdAt: toIso(notice.createdAt),
    updatedAt: toIso(notice.updatedAt),
    withdrawnAt: notice.withdrawnAt === null ? null : toIso(notice.withdrawnAt),
  });

  const existing = (id: string): NoticeRecord => {
    const notice = notices.find(id);
    if (!notice) throw new AppError('NOT_FOUND', NOT_FOUND);
    return notice;
  };

  const activeFor = (userId: string) => notices.listActive(userId, OPERATOR_LIMITS.noticesActiveMax);

  return {
    active(userId) {
      // 게시한 때는 updated_at이다: 쓰거나 고칠 때마다 바뀐다(내린 공지는 여기에 오지 않는다).
      const items = activeFor(userId).map(({ id, title, body, updatedAt, unread }) => ({
        id,
        title,
        body,
        publishedAt: toIso(updatedAt),
        unread,
      }));
      return { items, unreadCount: items.filter((item) => item.unread).length };
    },

    markSeen(userId) {
      const unread = activeFor(userId).filter((notice) => notice.unread);
      notices.markRead(userId, unread.map((notice) => notice.id), clock());
      return { ok: true };
    },

    markOneSeen(userId, id) {
      if (existing(id).withdrawnAt !== null) throw new AppError('NOT_FOUND', NOT_FOUND);
      notices.markRead(userId, [id], clock());
      return { ok: true };
    },

    page(requestedPage) {
      const total = notices.count();
      const window = pageWindow(total, requestedPage, OPERATOR_LIMITS.noticesPageSize);
      const { page, pageSize, pageCount } = window;
      return { items: notices.listPage(window).map(present), total, page, pageSize, pageCount };
    },

    create(operatorUserId, input) {
      const id = randomUUID();
      inTransaction(db, () => {
        const now = clock();
        notices.insert({ id, createdAt: now, ...input });
        // 쓴 사람에게는 자기 공지가 새 글로 뜨지 않게 한다.
        notices.markRead(operatorUserId, [id], now);
        log.append('notice.create', id, now);
      });
      return present(existing(id));
    },

    update(id, input) {
      inTransaction(db, () => {
        if (existing(id).withdrawnAt !== null) throw new AppError('VALIDATION', EDIT_WITHDRAWN);
        const now = clock();
        notices.update(id, input, now);
        log.append('notice.update', id, now);
      });
      return present(existing(id));
    },

    withdraw(id) {
      inTransaction(db, () => {
        if (existing(id).withdrawnAt !== null) throw new AppError('VALIDATION', ALREADY_WITHDRAWN);
        const now = clock();
        notices.withdraw(id, now);
        log.append('notice.withdraw', id, now);
      });
      return present(existing(id));
    },

    remove(id) {
      inTransaction(db, () => {
        const now = clock();
        if (existing(id).withdrawnAt === null) throw new AppError('VALIDATION', DELETE_NEEDS_WITHDRAW);
        notices.delete(id);
        log.append('notice.delete', id, now);
      });
      return { ok: true };
    },
  };
}
