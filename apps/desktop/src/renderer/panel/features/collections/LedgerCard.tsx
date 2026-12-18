import type { AutoCollectionDto, CollectionDto } from '@deeri/shared';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Result } from '../../../../common/result';
import { useFleetingText } from '../../../shared/hooks/useFleetingText';
import type { RequestState } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { WHY } from '../../why';
import { autoCardNote } from './auto-form';
import { CollectCard } from './CollectCard';
import type { CollectCard as CollectCardText } from './collection-text';

export interface LedgerCardProps<Saved> {
  card: CollectCardText;
  /** 가장 최근 취합. 요청한 적이 없으면 null */
  latest: CollectionDto | null;
  /** 요청·회수 창에서 한 일의 결과 */
  notice: string | null;
  /** 지금 취합을 요청할 수 있는지 (복후비: 끝난 달만) */
  requestable?: boolean;
  /** 요청할 수 없는 까닭: 꺼진 「취합 요청」을 누르면 캐릭터가 말한다. */
  requestWhy?: string;
  /** 자동 취합 요청의 설정. 켜져 있으면 직접 요청할 수 없다. 아직 모르면 null */
  auto?: AutoCollectionDto | null;
  onRequest: () => void;
  onRecall: () => void;
  ledger: {
    ready: boolean;
    download: () => Promise<Result<Saved>>;
    resultText: (saved: Saved) => string;
    /** 그사이 받을 수 없게 됐다는 오류 코드 */
    notReadyCode: string;
  };
  useFeatureRequest: () => RequestState;
  /** 화면의 자료가 서버와 달랐다: 새로 받는다. */
  onStale: () => void;
  /** 카드 아래의 팀원 목록. 「엑셀 다운로드」 버튼을 받아 목록 머리에 놓는다. */
  below?: (excel: ReactNode) => ReactNode;
}

/** 엑셀이 하나인 기능(자산·복후비)의 취합 카드(「취합 요청」「회수」)와, 그 아래 목록 머리에 놓이는 「엑셀 다운로드」 */
export function LedgerCard<Saved>(props: LedgerCardProps<Saved>) {
  const { card, latest, notice, requestable = true, requestWhy, auto = null, onRequest, onRecall, ledger, useFeatureRequest, onStale, below } = props;
  const autoNote = autoCardNote(auto);
  const canRequest = requestable && autoNote === null;
  const downloading = useFeatureRequest();
  const [saved, setSaved] = useFleetingText();

  const notReady = downloading.error !== null && downloading.error.code === ledger.notReadyCode;
  const latestStale = useRef(onStale);
  latestStale.current = onStale;
  useEffect(() => {
    if (notReady) latestStale.current();
  }, [notReady]);

  const download = async (): Promise<void> => {
    setSaved(null);
    const result = await downloading.run(ledger.download);
    if (result !== null) setSaved(ledger.resultText(result));
  };
  const openDialog = (open: () => void): void => {
    setSaved(null);
    downloading.clearError();
    open();
  };
  const shown = saved ?? (downloading.error ? null : notice);

  const excel = (
    <Button
      size="small"
      variant={latest && ledger.ready ? 'primary' : 'default'}
      disabled={!ledger.ready}
      why={WHY.ledgerNotReady}
      busy={downloading.busy}
      busyLabel="받는 중"
      onClick={() => void download()}
    >
      엑셀 다운로드
    </Button>
  );

  return (
    <>
      <CollectCard
        card={autoNote === null ? card : { ...card, notes: [...card.notes, autoNote] }}
        onRecall={latest?.state === 'active' ? () => openDialog(onRecall) : null}
        actions={
          <Button
            variant={latest || !canRequest ? 'default' : 'primary'}
            aria-haspopup="dialog"
            disabled={downloading.busy || !canRequest}
            why={autoNote !== null ? WHY.autoOn : requestable ? undefined : requestWhy}
            onClick={() => openDialog(onRequest)}
          >
            취합 요청
          </Button>
        }
      >
        <ErrorNotice error={downloading.error} />
        {shown && <Notice>{shown}</Notice>}
      </CollectCard>
      {below?.(excel)}
    </>
  );
}
