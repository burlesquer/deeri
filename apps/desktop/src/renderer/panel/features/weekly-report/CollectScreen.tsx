import type { UserDto, WeeklyReportTeamDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFleetingText } from '../../../shared/hooks/useFleetingText';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';
import { CollectionDialogs, type CollectionActions, type CollectionDialog } from '../collections/CollectionDialogs';
import { CollectionHistory } from '../collections/CollectionHistory';
import { isLapsed, listTitle, signMark } from '../collections/collection-text';
import { datesFrom } from '../collections/deadline';
import type { PastLedgers } from '../collections/PastCard';
import type { PastCollectionSource } from '../collections/PastCollection';
import { SignRows } from '../collections/SignRows';
import { LoadGuard } from '../welfare/parts';
import { DEADLINE_TICK_MS, remainingAmount } from '../welfare/sign-deadline';
import { useNow } from '../welfare/useNow';
import { CollectCards } from './CollectCards';
import { blockingWeek, memberMeta, requestPeople, TEAM_REFRESH_MS } from './collect-cards';
import { CompileViewer } from './CompileViewer';
import { MemberViewer, PastMemberViewer } from './MemberViewer';
import { weekRangeText } from './week';
import { useReportWeek, WeekNav, type ReportWeek } from './WeekNav';
import { useWeeklyLoad, useWeeklyRequest } from './weekly-context';
import './weekly-report.css';

/** 이름 줄이 둘로 늘고 안내가 떠도 패널의 높이 한도(800px)를 넘지 않는 수 */
const MEMBER_ROWS = 4;
const KEPT_NOTE = '적어 둔 업무는 그대로 남습니다.';

/** week: 서버에 보낼 주. 이번 주면 undefined */
const actionsOf = (week: string | undefined): CollectionActions<WeeklyReportTeamDto> => ({
  request: (input) => window.deeri.weeklyReport.requestCollection({ ...input, week }),
  recall: (input) => window.deeri.weeklyReport.recallCollection(input),
});

type Open = { kind: 'compile' } | { kind: 'member'; userId: string };

interface TeamViewProps {
  user: UserDto;
  week: ReportWeek;
  onHistory: () => void;
}

/** 고른 주의 취합: 서명 모으기, 최종 엑셀 정리, 팀원별 보고서 */
function TeamView({ user, week, onHistory }: TeamViewProps) {
  const { data, loading, error, reload, setData } = useWeeklyLoad(
    () => window.deeri.weeklyReport.team({ week: week.query }),
    week.weekStart,
  );
  const auto = useWeeklyLoad(() => window.deeri.weeklyReport.autoCollection(), 'auto');
  const [open, setOpen] = useState<Open | null>(null);
  const [dialog, setDialog] = useState<CollectionDialog | null>(null);
  const close = useCallback(() => setOpen(null), []);

  const collection = data?.week.collection ?? null;
  const [notice, setNotice] = useFleetingText();
  const waiting = collection?.state === 'active';
  // 다른 주의 취합이 진행 중이면, 그것이 끝나 요청할 수 있게 되는 때도 따라간다.
  useVisibleInterval(reload, TEAM_REFRESH_MS, waiting || (data !== null && blockingWeek(data) !== null));
  const now = useNow(DEADLINE_TICK_MS, data?.week.isCurrent === true || waiting);
  // 화면이 서버보다 먼저 기한을 넘겼다: 상태를 새로 받는다.
  const passed = waiting && remainingAmount(collection.deadline, now) === null;
  const latestReload = useRef(reload);
  latestReload.current = reload;
  useEffect(() => {
    if (passed) latestReload.current();
  }, [passed]);

  // 다른 주로 넘기면 앞 주에서 한 일의 결과는 지운다.
  const move = (weeks: -1 | 1): void => {
    setNotice(null);
    week.move(weeks);
  };
  const openDialog = (next: CollectionDialog | null): void => {
    setNotice(null);
    setDialog(next);
  };
  const member = open?.kind === 'member' ? data?.members.find(({ userId }) => userId === open.userId) : undefined;
  const lapsed = isLapsed(collection);

  return (
    <>
      <WeekNav week={{ ...week, move }} onHistory={onHistory} />
      <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <CollectCards
              key={`cards:${week.weekStart}`}
              team={data}
              auto={auto.data}
              now={now}
              week={week.query}
              notice={notice}
              onRequest={() => openDialog('request')}
              onRecall={() => openDialog('recall')}
              onCompile={() => setOpen({ kind: 'compile' })}
              onStale={reload}
              below={(side) => (
                <SignRows
                  key={`members:${week.weekStart}`}
                  title={listTitle(collection, data.members.length)}
                  foot={side}
                  pageRows={MEMBER_ROWS}
                  userId={user.id}
                  rows={data.members.map((item) => ({ ...item, meta: memberMeta(item, lapsed), mark: lapsed ? null : signMark(item.status) }))}
                  open={{ label: '주간보고서 보기', onOpen: (userId) => setOpen({ kind: 'member', userId }) }}
                />
              )}
            />
            <CollectionDialogs
              open={dialog}
              onOpen={setDialog}
              latest={collection}
              actions={actionsOf(week.query)}
              useFeatureRequest={useWeeklyRequest}
              request={{ title: '취합 요청' }}
              people={requestPeople(data.members)}
              dates={datesFrom(now)}
              keptNote={KEPT_NOTE}
              onDone={(team, done) => {
                setData(team);
                setNotice(done);
              }}
              onStale={reload}
            />
            {open?.kind === 'compile' && (
              <CompileViewer
                weekStart={data.week.weekStart}
                week={week.query}
                onClose={() => {
                  reload();
                  close();
                }}
              />
            )}
            {member && (
              <MemberViewer
                member={member}
                teamName={user.team?.name ?? ''}
                weekStart={data.week.weekStart}
                week={week.query}
                onClose={close}
              />
            )}
          </>
        )}
      </LoadGuard>
    </>
  );
}

const PAST_LEDGERS: PastLedgers = {
  buttons: [
    { kind: 'main', label: '개인별 엑셀' },
    { kind: 'final', label: '최종 엑셀' },
  ],
  texts: {
    note: '개인별은 이 취합이 끝났을 때의 업무, 최종은 정리한 글입니다.',
  },
  download: (input) => window.deeri.weeklyReport.downloadCollectionLedger(input),
  useFeatureRequest: useWeeklyRequest,
};
const listCollections = () => window.deeri.weeklyReport.collections();

/** 취합 (주간보고서 관리자): 주마다의 취합과, 지난 취합까지 모은 목록 */
export function CollectScreen({ user }: { user: UserDto }) {
  const week = useReportWeek();
  const [history, setHistory] = useState(false);
  if (!history) return <TeamView user={user} week={week} onHistory={() => setHistory(true)} />;

  const source: PastCollectionSource = {
    useFeatureLoad: useWeeklyLoad,
    load: (input) => window.deeri.weeklyReport.collection(input),
    ledgers: PAST_LEDGERS,
    viewer: {
      label: '그때의 주간보고서 보기',
      render: (detail, member, onClose) => (
        <PastMemberViewer collection={detail.collection} member={member} teamName={user.team?.name ?? ''} onClose={onClose} />
      ),
    },
  };
  return (
    <CollectionHistory
      title="주간보고서 · 취합 목록"
      hint="누르면 그때의 팀원별 서명과 엑셀을 봅니다."
      userId={user.id}
      list={listCollections}
      scopeText={({ scope }) => weekRangeText(scope)}
      source={source}
      onBack={() => setHistory(false)}
    />
  );
}
