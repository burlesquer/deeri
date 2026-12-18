import type { AssetCollectionDetailDto, AssetTeamDto, CollectionDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFleetingText } from '../../../shared/hooks/useFleetingText';
import type { LoadState } from '../../../shared/hooks/useLoad';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';
import { CollectionDialogs, type CollectionActions, type CollectionDialog } from '../collections/CollectionDialogs';
import { CollectionHistory } from '../collections/CollectionHistory';
import { isLapsed, listTitle } from '../collections/collection-text';
import { datesFrom } from '../collections/deadline';
import { LedgerCard } from '../collections/LedgerCard';
import type { PastLedgers } from '../collections/PastCard';
import { PastCollection, type PastCollectionSource } from '../collections/PastCollection';
import { PeriodNav } from '../collections/PeriodNav';
import { SignRows } from '../collections/SignRows';
import { useReloadWhen } from '../collections/useReloadWhen';
import { LoadGuard } from '../welfare/parts';
import { DEADLINE_TICK_MS } from '../welfare/sign-deadline';
import { useNow } from '../welfare/useNow';
import { useAssetsLoad, useAssetsRequest } from './assets-context';
import { TEAM_MEMBER_ROWS } from './assets-layout';
import { collectionName } from './format';
import { MemberViewer, PastMemberViewer } from './MemberViewer';
import type { SheetBylineInput } from './sheet';
import { deadlinePassedLocally } from './status-card';
import { ledgerResultText, memberMark, memberMeta, pastCountText, requestPeople, TEAM_REFRESH_MS, teamCard } from './team-status';

const KEPT_NOTE = '적어 둔 자산은 그대로 남습니다.';
const PAST_LEDGERS: PastLedgers = {
  buttons: [{ kind: 'main', label: '엑셀 다운로드' }],
  texts: { note: '엑셀은 이 취합이 끝났을 때의 자산 목록입니다.' },
  download: (input) => window.deeri.assets.downloadCollectionLedger(input),
  useFeatureRequest: useAssetsRequest,
};

const ACTIONS: CollectionActions<AssetTeamDto> = {
  request: (input) => window.deeri.assets.requestCollection(input),
  recall: (input) => window.deeri.assets.recallCollection(input),
};
const listCollections = () => window.deeri.assets.collections();

export interface DownloadScreenProps {
  userId: string;
  /** 내 팀: 팀원의 자산 확인서에 적는다. */
  team: SheetBylineInput['team'];
}

interface LatestViewProps extends DownloadScreenProps {
  state: LoadState<AssetTeamDto>;
}

/** 가장 최근 취합: 요청·회수·엑셀과 팀원별 건수. 줄을 누르면 그 사람의 자산 확인서를 본다. */
function LatestView({ userId, team, state }: LatestViewProps) {
  const { data, loading, error, reload, setData } = state;
  const auto = useAssetsLoad(() => window.deeri.assets.autoCollection(), 'auto');
  const [viewing, setViewing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<CollectionDialog | null>(null);
  const closeViewer = useCallback(() => setViewing(null), []);

  const collection = data?.collection ?? null;
  const [notice, setNotice] = useFleetingText();
  const waiting = collection?.active === true;
  const lapsed = isLapsed(collection);
  // 취합이 진행 중인 동안에만 다시 묻는다. 패널을 숨기면 멈춘다.
  useVisibleInterval(reload, TEAM_REFRESH_MS, waiting);
  const now = useNow(DEADLINE_TICK_MS, waiting);
  // 화면이 서버보다 먼저 기한을 넘겼다: 상태를 새로 받는다.
  const passed = deadlinePassedLocally(collection, now);
  const latestReload = useRef(reload);
  latestReload.current = reload;
  useEffect(() => {
    if (passed) latestReload.current();
  }, [passed]);

  const openDialog = (next: CollectionDialog): void => {
    setNotice(null);
    setDialog(next);
  };
  const member = data?.members.find((item) => item.userId === viewing);

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && (
        <>
          <LedgerCard
            card={teamCard(data, now)}
            latest={collection}
            notice={notice}
            auto={auto.data}
            onRequest={() => openDialog('request')}
            onRecall={() => openDialog('recall')}
            ledger={{
              ready: data.ledgerReady,
              download: () => window.deeri.assets.downloadLedger(),
              resultText: ledgerResultText,
              notReadyCode: 'ASSET_LEDGER_NOT_READY',
            }}
            useFeatureRequest={useAssetsRequest}
            onStale={reload}
            below={(excel) => (
              <SignRows
                title={listTitle(collection, data.members.length)}
                foot={excel}
                pageRows={TEAM_MEMBER_ROWS}
                userId={userId}
                rows={data.members.map((item) => ({
                  ...item,
                  meta: memberMeta(item, lapsed),
                  ...memberMark(item, lapsed),
                }))}
                open={{ label: '자산 확인서 보기', onOpen: setViewing }}
              />
            )}
          />
          {member &&
            (collection && member.status === 'deemed' ? (
              // 자동 서명은 마감 때의 목록으로 보여 준다: 그 뒤에 바뀐 목록에 서명한 것처럼 보이지 않게 한다.
              <PastMemberViewer
                collection={collection}
                member={{ ...member, status: 'deemed', signedAt: null }}
                team={team}
                onClose={closeViewer}
              />
            ) : (
              <MemberViewer member={member} team={team} collection={collection} onClose={closeViewer} />
            ))}
          <CollectionDialogs
            open={dialog}
            onOpen={setDialog}
            latest={collection}
            actions={ACTIONS}
            useFeatureRequest={useAssetsRequest}
            request={{ title: '취합 요청' }}
            people={requestPeople(data.members)}
            dates={datesFrom(Date.now())}
            keptNote={KEPT_NOTE}
            onDone={(updated, done) => {
              setData(updated);
              setNotice(done);
            }}
            onStale={reload}
          />
        </>
      )}
    </LoadGuard>
  );
}

const navTitle = (shown: CollectionDto | null | undefined): string => (shown ? collectionName(shown) : '취합');

/** 취합 (자산 관리자): 가장 최근 취합과, ◀ ▶로 넘겨 보는 지난 취합, 취합 목록 */
export function DownloadScreen({ userId, team }: DownloadScreenProps) {
  const state = useAssetsLoad(() => window.deeri.assets.team());
  const list = useAssetsLoad(listCollections);
  const [history, setHistory] = useState(false);
  /** 보고 있는 지난 취합. 가장 최근 것이면 null */
  const [pastId, setPastId] = useState<string | null>(null);
  const current = state.data?.collection ?? null;
  // 요청하거나 회수하면 넘겨 볼 취합도 달라진다.
  useReloadWhen(current?.id ?? '', list.reload);

  const source: PastCollectionSource<AssetCollectionDetailDto> = {
    useFeatureLoad: useAssetsLoad,
    load: (input) => window.deeri.assets.collection(input),
    ledgers: PAST_LEDGERS,
    countText: pastCountText,
    viewer: {
      label: '그때의 자산 확인서 보기',
      render: (detail, member, onClose) => (
        <PastMemberViewer collection={detail.collection} member={member} team={team} onClose={onClose} />
      ),
    },
  };
  if (history) {
    return (
      <CollectionHistory
        title="자산 · 취합 목록"
        hint="누르면 그때의 팀원별 서명과 엑셀을 봅니다."
        userId={userId}
        list={listCollections}
        scopeText={() => null}
        source={source}
        onBack={() => setHistory(false)}
      />
    );
  }

  const past = (list.data?.collections ?? []).filter(({ id, state: status }) => status !== 'recalled' && id !== current?.id);
  const index = past.findIndex(({ id }) => id === pastId);
  const shown = past[index] ?? null;
  const older = past[index + 1];
  return (
    <>
      <PeriodNav
        title={navTitle(shown ?? current)}
        position={shown ? '지난' : '최근'}
        prev={{
          label: '이전 취합',
          onMove: current && older ? () => setPastId(older.id) : null,
        }}
        next={{
          label: '다음 취합',
          onMove: shown ? () => setPastId(past[index - 1]?.id ?? null) : null,
        }}
        onHistory={() => setHistory(true)}
      />
      {shown ? (
        <PastCollection key={shown.id} id={shown.id} userId={userId} source={source} />
      ) : (
        <LatestView userId={userId} team={team} state={state} />
      )}
    </>
  );
}
