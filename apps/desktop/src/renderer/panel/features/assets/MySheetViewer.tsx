import { Notice } from '../../../shared/ui/Notice';
import { DeemedMark } from '../welfare/DeemedMark';
import { LoadGuard } from '../welfare/parts';
import { SignaturePad } from '../welfare/SignaturePad';
import { AssetSheet } from './AssetSheet';
import { useAssetsLoad } from './assets-context';
import { collectionName } from './format';
import { NO_LIST_NOTICE } from './MemberViewer';
import { SheetViewer } from './SheetViewer';

const ignore = (): void => undefined;

export interface MySheetViewerProps {
  /** 끝난 취합 */
  collection: { id: string; requestedAt: string };
  /** 카드의 첫 줄 (예: 자동 서명 · 10월 14일 17:00) */
  lead: string;
  /** 확인서 제목 아래 한 줄 */
  byline: string;
  onClose: () => void;
}

/** 크게 보기: 끝난 취합에 남은 내 자산 확인서. 자동 서명이면 그렇다고 적은 띠를 얹는다. 보기만 한다. */
export function MySheetViewer({ collection, lead, byline, onClose }: MySheetViewerProps) {
  const { id } = collection;
  const { data, loading, error, reload } = useAssetsLoad(() => window.deeri.assets.mySheet({ id }), id);
  const name = collectionName(collection);
  return (
    <SheetViewer label={`${name} 자산 확인서`} state={`${name} · ${lead}`} onClose={onClose}>
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data?.assets && (
          <AssetSheet byline={byline} assets={data.assets}>
            {data.signature ? (
              <SignaturePad strokes={data.signature.strokes} onChange={ignore} disabled label="내 서명" />
            ) : (
              <DeemedMark />
            )}
          </AssetSheet>
        )}
        {data && !data.assets && <Notice>{NO_LIST_NOTICE}</Notice>}
      </LoadGuard>
    </SheetViewer>
  );
}
