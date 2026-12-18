import type { AssetDto, AssetListDto, AssetOptionsDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ok, type Result } from '../../../../common/result';
import { PeriodNav } from '../collections/PeriodNav';
import { useReloadWhen } from '../collections/useReloadWhen';
import { LoadGuard } from '../welfare/parts';
import { DEADLINE_TICK_MS } from '../welfare/sign-deadline';
import { useNow } from '../welfare/useNow';
import { AssetForm } from './AssetForm';
import { assetRow, mineTitle } from './asset-rows';
import { useAssets, useAssetsLoad } from './assets-context';
import { assetPageRows } from './assets-layout';
import { CollectionCard } from './CollectionCard';
import { collectionName } from './format';
import { ItemList } from './ItemList';
import { sheetByline, type SheetBylineInput } from './sheet';
import { MySheetViewer } from './MySheetViewer';
import { PastMine } from './PastMine';
import { SignedViewer } from './SignedViewer';
import { SignViewer } from './SignViewer';
import { deadlinePassedLocally, statusCard } from './status-card';

interface MineData {
  /** 내 자산. 자산 관리자에게는 본인 것 다음에 공용이 온다. */
  assets: readonly AssetDto[];
  options: AssetOptionsDto;
}

/** 목록과 드롭다운 항목을 함께 받는다. 하나라도 실패하면 그 오류를 돌려준다. */
async function fetchMineData(): Promise<Result<MineData>> {
  const [mine, options] = await Promise.all([window.deeri.assets.mine(), window.deeri.assets.options()]);
  if (!mine.ok) return mine;
  if (!options.ok) return options;
  return ok({ assets: mine.data.assets, options: options.data });
}

/** 펼친 폼: 고치는 자산의 id. 새로 적으면 null */
interface Editing {
  id: string | null;
}

export interface StatusScreenProps {
  /** 나: 닉네임은 자산 관리자의 폼에서 "나 (닉네임)"으로 쓰고, 이름과 함께 자산 확인서에 적는다. */
  me: SheetBylineInput['signer'];
  /** 내 팀: 자산 확인서에 적는다. */
  team: SheetBylineInput['team'];
}

/**
 * 현황: 내 자산. 팀원도 자산 관리자도 같은 화면이다. 가장 최근 취합의 카드가 맨 위에 있어 거기서 자산 확인서를 열어 서명하거나 서명한 것을 다시 보고, 자산은 언제든 고친다.
 * ◀ ▶로 지난 취합을 보면 목록도 그 취합의 것이고, 보기만 한다(PastMine).
 * 자산 관리자의 목록에는 공용도 같이 나오고, 폼에 사용자(나 / 공용) 칸이 더 있다.
 */
export function StatusScreen({ me, team }: StatusScreenProps) {
  const { overview, changed } = useAssets();
  const [editing, setEditing] = useState<Editing | null>(null);
  /** 열려 있는 뷰어: 서명하기 / 서명한 확인서 크게 보기 */
  const [viewer, setViewer] = useState<'sign' | 'view' | null>(null);
  const { data, loading, error, reload, setData } = useAssetsLoad(fetchMineData);
  const signed = useAssetsLoad(() => window.deeri.assets.myCollections());
  /** 보고 있는 지난 취합. 가장 최근 것이면 null */
  const [pastId, setPastId] = useState<string | null>(null);
  const closeForm = useCallback(() => setEditing(null), []);
  const closeViewer = useCallback(() => setViewer(null), []);

  // 취합이 진행 중인 동안에만 시계를 다시 읽는다: 남은 시간이 줄어든다. 카드가 있는지는 서버가 말한 상태만 따른다.
  const now = useNow(DEADLINE_TICK_MS, overview.collection?.active === true);
  const latest = overview.myStatus === null ? null : overview.collection;
  // 새 취합이 오거나 회수되면 넘겨 볼 취합도 달라진다.
  useReloadWhen(overview.collection?.id ?? '', signed.reload);
  const past = (signed.data?.collections ?? []).filter(({ id }) => id !== overview.collection?.id);
  // 지금 취합의 대상이 아니면(나갔다가 다시 들어왔다) 지난 취합부터 보여 준다.
  const index = Math.max(past.findIndex(({ id }) => id === pastId), latest ? -1 : 0);
  const pastShown = past[index] ?? null;
  const older = past[index + 1];
  const newer = past[index - 1];
  const shown = pastShown ?? latest;
  const card = statusCard(overview, now);

  // 화면이 서버보다 먼저 기한을 넘겼다: 요약과 메뉴의 느낌표를 서버에 다시 물어 맞춘다.
  const passed = deadlinePassedLocally(overview.collection, now);
  const latestChanged = useRef(changed);
  latestChanged.current = changed;
  useEffect(() => {
    if (passed) latestChanged.current();
  }, [passed]);

  // 고치던 줄이 그사이 사라졌으면(다른 곳에서 지웠다) 폼을 닫는다: 없는 줄을 새로 적는 일이 없게 한다.
  const editingId = editing?.id ?? null;
  const editingAsset = editingId === null ? null : (data?.assets.find((asset) => asset.id === editingId) ?? null);
  const missing = editingId !== null && data !== null && editingAsset === null;
  useEffect(() => {
    if (missing) setEditing(null);
  }, [missing]);

  // 저장·삭제의 응답은 새 목록이다. 취합 중에 서명한 뒤였다면 서명이 풀리는데, 그 요약은 메인 프로세스가 다시 받게 한다.
  const withList = (current: MineData) => (list: AssetListDto): void => {
    setData({ ...current, assets: list.assets });
    setEditing(null);
  };

  const byline = sheetByline({ team, signer: me, collection: shown });

  if (data && editing && !missing) {
    return (
      <AssetForm
        asset={editingAsset}
        options={data.options}
        managerNickname={overview.isManager ? me.nickname : null}
        onSaved={withList(data)}
        onClose={closeForm}
      />
    );
  }

  return (
    <>
      {shown && (
        <PeriodNav
          title={collectionName(shown)}
          position={pastShown ? '지난' : '최근'}
          prev={{ label: '이전 취합', onMove: older ? () => setPastId(older.id) : null }}
          next={{
            label: '다음 취합',
            onMove: pastShown && (newer ?? latest) ? () => setPastId(newer?.id ?? null) : null,
          }}
        />
      )}
      {pastShown ? (
        <PastMine key={pastShown.id} collection={pastShown} byline={byline} />
      ) : (
        <>
          {card && (
            <CollectionCard
              card={card}
              onOpen={data ? () => setViewer(card.status === 'pending' ? 'sign' : 'view') : null}
            />
          )}
          <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
            {data && (
              <ItemList
                title={mineTitle(data.assets)}
                rows={data.assets.map(assetRow)}
                pageRows={assetPageRows(card?.status ?? null)}
                onEdit={(row) => setEditing({ id: row.id })}
                onRemoved={withList(data)}
                onAdd={() => setEditing({ id: null })}
              />
            )}
          </LoadGuard>
        </>
      )}
      {viewer === 'sign' && data && !pastShown && (
        <SignViewer assets={data.assets} byline={byline} onListChanged={reload} onClose={closeViewer} />
      )}
      {viewer === 'view' && data && latest && !pastShown &&
        (card?.status === 'deemed' ? (
          <MySheetViewer collection={latest} lead={card.lead} byline={byline} onClose={closeViewer} />
        ) : (
          <SignedViewer key={latest.id} collection={latest} assets={data.assets} byline={byline} onClose={closeViewer} />
        ))}
    </>
  );
}
