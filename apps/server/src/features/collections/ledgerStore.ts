import { COLLECTION_LEDGER_KINDS, type CollectionLedgerKind } from '@deeri/shared';
import type { SecretBox } from '../welfare/secretBox.js';
import type { CollectionRecord, CollectionRepository } from './repository.js';

/**
 * 끝난 취합의 엑셀에 들어갈 내용을 암호화해 둔다(카드번호와 업무 글이 들어간다). 엑셀 파일은 받을 때 그린다.
 * 암호문은 그 취합과 종류에 묶여 다른 취합의 것으로 옮겨 붙일 수 없다.
 */
export interface LedgerStore<Content> {
  save(record: CollectionRecord, content: Content, at: number): void;
  /** 남아 있지 않거나 읽을 수 없으면(키가 바뀜) null */
  read(record: CollectionRecord): Content | null;
}

const ownerOf = ({ id }: CollectionRecord, kind: CollectionLedgerKind): string => `collection-ledger:${kind}:${id}`;

export function createLedgerStore<Content>(
  collections: Pick<CollectionRepository, 'saveLedger' | 'ledger'>,
  secrets: SecretBox,
  kind: CollectionLedgerKind,
): LedgerStore<Content> {
  return {
    save: (record, content, at) =>
      collections.saveLedger(record, kind, secrets.encrypt(JSON.stringify(content), ownerOf(record, kind)), at),

    read(record) {
      const stored = collections.ledger(record, kind);
      if (stored === null) return null;
      try {
        // 이 저장소가 적은 값만 풀린다(AAD). 그래서 모양을 다시 검사하지 않는다.
        return JSON.parse(secrets.decrypt(stored, ownerOf(record, kind))) as Content;
      } catch {
        return null;
      }
    },
  };
}

/** 그 취합에서 받을 수 있는 엑셀 */
export const savedLedgerKinds = (
  collections: Pick<CollectionRepository, 'ledger'>,
  record: CollectionRecord,
): CollectionLedgerKind[] => COLLECTION_LEDGER_KINDS.filter((kind) => collections.ledger(record, kind) !== null);
