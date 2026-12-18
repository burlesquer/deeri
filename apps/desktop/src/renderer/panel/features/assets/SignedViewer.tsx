import type { AssetDto } from '@deeri/shared';
import { useEffect, useRef } from 'react';
import { LoadGuard } from '../welfare/parts';
import { SignaturePad } from '../welfare/SignaturePad';
import { AssetSheet } from './AssetSheet';
import { useAssets, useAssetsLoad } from './assets-context';
import { collectionName } from './format';
import { sheetAssets, signedStateText } from './sheet';
import { SheetViewer } from './SheetViewer';

const ignore = (): void => undefined;

export interface SignedViewerProps {
  /** 서명한 취합 */
  collection: { id: string; requestedAt: string };
  /** 지금의 내 자산: 예전 서명이라 그때의 목록이 없을 때만 쓴다. */
  assets: readonly AssetDto[];
  /** 확인서 제목 아래 한 줄 */
  byline: string;
  onClose: () => void;
}

/** 크게 보기: 내가 서명한 자산 확인서. 서명할 때의 목록 위에 그때 그린 서명을 얹어 보여 준다. 보기만 한다. */
export function SignedViewer({ collection, assets, byline, onClose }: SignedViewerProps) {
  const { changed } = useAssets();
  const { data, loading, error, reload } = useAssetsLoad(
    () => window.deeri.assets.signature({ collectionId: collection.id }),
    collection.id,
  );

  // 그사이 서명이 풀렸다(ASSET_NOT_FOUND: 다른 곳에서 자산을 고쳤다): 카드와 메뉴의 느낌표를 새로 맞춘다.
  const gone = error?.code === 'ASSET_NOT_FOUND';
  const latestChanged = useRef(changed);
  latestChanged.current = changed;
  useEffect(() => {
    if (gone) latestChanged.current();
  }, [gone]);

  const name = collectionName(collection);

  return (
    <SheetViewer
      label={`${name} 자산 확인서`}
      state={`${name} · ${data ? signedStateText(data.signedAt) : '불러오는 중'}`}
      onClose={onClose}
    >
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <AssetSheet byline={byline} assets={sheetAssets(data, assets)}>
            <SignaturePad strokes={data.strokes} onChange={ignore} disabled label="내 서명" />
          </AssetSheet>
        )}
      </LoadGuard>
    </SheetViewer>
  );
}
