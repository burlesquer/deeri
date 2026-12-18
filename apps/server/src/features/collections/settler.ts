import type { FastifyInstance } from 'fastify';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { isEnded, type CollectionBook, type CollectionView } from './book.js';
import type { LedgerStore } from './ledgerStore.js';
import type { CollectionRepository } from './repository.js';

/**
 * 막 끝난 취합마다 그때의 엑셀 내용을 한 번 남긴다. 던지지 않는다.
 * 취합은 시각만으로도 끝나므로 끝나는 순간을 따로 기다리지 않는다: 무엇이든 바뀌기 직전과 지난 취합을 읽기 직전에 부르면,
 * 남는 내용은 끝났을 때와 같다.
 */
export type SettleLedgers = () => void;

export interface SettlerLogger {
  warn(fields: object, message: string): void;
}

interface Deps<Content> {
  db: Db;
  collections: Pick<CollectionRepository, 'unsettled' | 'settle'>;
  book: Pick<CollectionBook, 'get'>;
  store: Pick<LedgerStore<Content>, 'save'>;
  /** 지금 그 취합의 엑셀에 들어갈 내용. 넣을 것이 없으면 null */
  contentOf(view: CollectionView): Content | null;
  clock: Clock;
  log: SettlerLogger;
}

export function createLedgerSettler<Content>(deps: Deps<Content>): SettleLedgers {
  const { db, collections, book, store, contentOf, clock, log } = deps;
  return () => {
    for (const record of collections.unsettled(clock())) {
      try {
        inTransaction(db, () => {
          const view = book.get(record.teamId, record.id);
          if (!isEnded(view)) return;
          const content = contentOf(view);
          if (content !== null) store.save(record, content, clock());
          collections.settle(record, clock());
        });
      } catch (error) {
        // 한 취합을 남기지 못해도 다른 일은 막지 않는다. 다음 요청 때 다시 해 본다.
        const reason = error instanceof Error ? error.message : String(error);
        log.warn({ collectionId: record.id, reason }, 'failed to keep the ledger of an ended collection');
      }
    }
  };
}

/** 무언가를 바꾸는 요청마다, 처리하기 직전에 막 끝난 취합의 내용을 남긴다. */
export function registerLedgerSettling(app: FastifyInstance, settlers: readonly SettleLedgers[]): void {
  app.addHook('preHandler', async (request) => {
    if (request.method === 'GET' || request.method === 'HEAD') return;
    for (const settle of settlers) settle();
  });
}
