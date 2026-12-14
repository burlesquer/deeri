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
  /** 지금 게시 중인 공지를 모두 읽은 것으로 한다. */
  markSeen(userId: string): { ok: true };
  // ---- 아래는 운영자만 (라우트가 확인한다) ----
  page(requestedPage: number): OperatorNoticePageDto;
  create(operatorUserId: string, input: NoticeRequest): OperatorNoticeDto;
  /** 내린 공지를 고치면 다시 게시된다: 내림이 풀리고 모두에게 안 읽음이 된다. */
  update(operatorUserId: string, id: string, input: NoticeRequest): OperatorNoticeDto;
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
const DELETE_NEEDS_WITHDRAW = '사용자에게 보이고 있습니다. 삭제하려면 먼저 내려야 합니다.';

const toIso = (ms: number): string => new Date(ms).toISOString();

export function createNoticeService({ db, notices, log, clock }: Deps): NoticeService {
  const present = (notice: NoticeRecord): OperatorNoticeDto => ({
    id: notice.id,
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
      const items = activeFor(userId).map(({ id, body, unread }) => ({ id, body, unread }));
      return { items, unreadCount: items.filter((item) => item.unread).length };
    },

    markSeen(userId) {
      const unread = activeFor(userId).filter((notice) => notice.unread);
      notices.markRead(userId, unread.map((notice) => notice.id), clock());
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

    update(operatorUserId, id, input) {
      inTransaction(db, () => {
        const now = clock();
        const wasWithdrawn = existing(id).withdrawnAt !== null;
        notices.update(id, input, now);
        if (wasWithdrawn) {
          notices.clearReads(id);
          notices.markRead(operatorUserId, [id], now);
        }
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
