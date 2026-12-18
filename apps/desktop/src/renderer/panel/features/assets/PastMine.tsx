import { useCallback, useState } from 'react';
import { LoadGuard } from '../welfare/parts';
import { assetRow, pastTitle } from './asset-rows';
import { useAssetsLoad } from './assets-context';
import { assetPageRows } from './assets-layout';
import { CollectionCard } from './CollectionCard';
import { ItemRows } from './ItemList';
import { NO_LIST_NOTICE } from './MemberViewer';
import { MySheetViewer } from './MySheetViewer';
import { pastStatusCard, type MyCollection } from './status-card';

export interface PastMineProps {
  /** 지난 취합 */
  collection: MyCollection;
  /** 확인서 제목 아래 한 줄 */
  byline: string;
}

/** 지난 취합의 내 자산: 카드도 목록도 그 취합에 남은 것이다. 지금의 목록과 섞이지 않게 보기만 한다. */
export function PastMine({ collection, byline }: PastMineProps) {
  const { id } = collection;
  const { data, loading, error, reload } = useAssetsLoad(() => window.deeri.assets.mySheet({ id }), id);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const assets = data?.assets ?? null;
  // 받는 동안에는 버튼을 끈 채로 둔다: 있다가 없어지는 것보다 덜 흔들린다.
  const card = pastStatusCard(collection, data === null || assets !== null);

  return (
    <>
      <CollectionCard card={card} onOpen={assets ? () => setOpen(true) : null} />
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <ItemRows
            title={pastTitle(assets)}
            rows={(assets ?? []).map(assetRow)}
            pageRows={assetPageRows(card.status)}
            emptyText={assets ? '취합한 자산이 없습니다.' : NO_LIST_NOTICE}
          />
        )}
      </LoadGuard>
      {open && <MySheetViewer collection={collection} lead={card.lead} byline={byline} onClose={close} />}
    </>
  );
}
