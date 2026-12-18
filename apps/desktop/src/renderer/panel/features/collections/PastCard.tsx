import type { CollectionDetailDto, CollectionLedgerKind } from '@deeri/shared';
import { useEffect, useRef, useState } from 'react';
import type { CollectionLedgerInput, CollectionLedgerSaveResult } from '../../../../common/collection-payloads';
import type { Result } from '../../../../common/result';
import { useFleetingText } from '../../../shared/hooks/useFleetingText';
import type { RequestState } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { WHY } from '../../why';
import { CollectCard } from './CollectCard';
import { pastCard, pastLedgerNotes, type PastLedgerTexts } from './collection-text';

export interface PastLedgers {
  /** 왼쪽부터. 마지막 것이 주된 엑셀이다 */
  buttons: readonly { kind: CollectionLedgerKind; label: string }[];
  texts: PastLedgerTexts;
  download: (input: CollectionLedgerInput) => Promise<Result<CollectionLedgerSaveResult>>;
  useFeatureRequest: () => RequestState;
}

export interface PastCardProps {
  detail: Pick<CollectionDetailDto, 'collection' | 'members' | 'ledgers'>;
  ledgers: PastLedgers;
  /** 그사이 받을 수 없게 된 엑셀이 있다: 새로 받는다. */
  onStale: () => void;
}

const savedText = ({ saved, fileName }: CollectionLedgerSaveResult): string =>
  saved ? `${fileName ? `${fileName}: ` : ''}저장했습니다.` : '저장을 취소했습니다.';

/** 지난 취합의 카드. 끝난 취합은 그때의 엑셀을 받을 수 있다. 진행 중이거나 회수했거나 남은 엑셀이 없으면 버튼이 없다. */
export function PastCard({ detail, ledgers, onStale }: PastCardProps) {
  const { buttons, texts, download, useFeatureRequest } = ledgers;
  const { collection, members, ledgers: kinds } = detail;
  const { run, busy, error } = useFeatureRequest();
  const [asked, setAsked] = useState<CollectionLedgerKind | null>(null);
  const [saved, setSaved] = useFleetingText();
  const primary = buttons.filter(({ kind }) => kinds.includes(kind)).at(-1)?.kind;

  const missing = error?.code === 'COLLECTION_LEDGER_MISSING';
  const latestStale = useRef(onStale);
  latestStale.current = onStale;
  useEffect(() => {
    if (missing) latestStale.current();
  }, [missing]);

  const save = async (kind: CollectionLedgerKind): Promise<void> => {
    setSaved(null);
    setAsked(kind);
    const result = await run(() => download({ id: collection.id, kind }));
    if (result !== null) setSaved(savedText(result));
  };
  const actions = collection.state === 'ended' && kinds.length > 0 && (
    <>
      {buttons.map(({ kind, label }) => (
        <Button
          key={kind}
          variant={kind === primary ? 'primary' : 'default'}
          disabled={busy || !kinds.includes(kind)}
          why={kinds.includes(kind) ? undefined : WHY.pastNoFinal}
          busy={busy && asked === kind}
          busyLabel="받는 중"
          onClick={() => void save(kind)}
        >
          {label}
        </Button>
      ))}
    </>
  );

  return (
    <CollectCard card={pastCard(collection, members, pastLedgerNotes(kinds, texts))} actions={actions}>
      <ErrorNotice error={error} />
      {saved && <Notice>{saved}</Notice>}
    </CollectCard>
  );
}
