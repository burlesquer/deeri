import type { WelfareLedgerStatusDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LedgerSaveResult } from '../../../../common/payloads';
import { useFleetingText } from '../../../shared/hooks/useFleetingText';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';
import { Notice } from '../../../shared/ui/Notice';
import type { ScreenProps } from '../../router';
import { CollectionDialogs, type CollectionActions, type CollectionDialog } from '../collections/CollectionDialogs';
import { CollectionHistory } from '../collections/CollectionHistory';
import { listTitle } from '../collections/collection-text';
import { datesFrom } from '../collections/deadline';
import { LedgerCard } from '../collections/LedgerCard';
import type { PastCollectionSource } from '../collections/PastCollection';
import { PeriodNav } from '../collections/PeriodNav';
import { SignRows } from '../collections/SignRows';
import { canGoNextMonth, canGoPrevMonth, kstToday, monthLabel, monthNumber, monthOf, shiftMonth } from './dates';
import { LEDGER_SCOPE_NOTE, ledgerResultText } from './labels';
import {
  blockingMonth,
  canRequestMonth,
  hasCollectedCapture,
  LEDGER_MEMBERS_PAGE_SIZE,
  LEDGER_STATUS_REFRESH_MS,
  ledgerCard,
  ledgerExcludedText,
  ledgerMemberMark,
  ledgerMemberMeta,
  ledgerPhase,
  monthPosition,
  noCaptureNote,
  requestPeople,
  requestWhy,
  startMonth,
} from './ledger-status';
import { MemberCaptureViewer } from './MemberCaptureViewer';
import { LoadGuard } from './parts';
import { DEADLINE_TICK_MS, remainingAmount } from './sign-deadline';
import { useNow } from './useNow';
import { useWelfareLoad, useWelfareRequest } from './welfare-context';

const VIEW_CAPTURE_LABEL = '캡처 보기';
const KEPT_NOTE = '캡처는 그대로 남습니다.';

const HISTORY_SOURCE: PastCollectionSource = {
  useFeatureLoad: useWelfareLoad,
  load: (input) => window.deeri.welfare.collection(input),
  ledgers: {
    buttons: [{ kind: 'main', label: '엑셀 다운로드' }],
    texts: { note: '엑셀은 이 취합이 끝났을 때의 장부입니다.' },
    download: (input) => window.deeri.welfare.downloadCollectionLedger(input),
    useFeatureRequest: useWelfareRequest,
  },
  viewer: {
    label: VIEW_CAPTURE_LABEL,
    canOpen: ({ status }) => hasCollectedCapture(status),
    render: ({ collection }, member, onClose) => <MemberCaptureViewer collection={collection} member={member} onClose={onClose} />,
  },
};
const listCollections = () => window.deeri.welfare.collections();

const actionsOf = (month: string): CollectionActions<WelfareLedgerStatusDto> => ({
  request: (input) => window.deeri.welfare.requestCollection({ month, ...input }),
  recall: (input) => window.deeri.welfare.recallCollection(input),
});

const savedText = (saved: LedgerSaveResult): string => `${saved.fileName ? `${saved.fileName}: ` : ''}${ledgerResultText(saved)}`;

interface MonthViewProps {
  month: string;
  currentMonth: string;
  userId: string;
}

/** 한 달의 취합: 요청·회수·장부 엑셀과 팀원별 상태. 서명한(자동 서명 포함) 팀원을 누르면 그 캡처를 본다. */
function MonthView({ month, currentMonth, userId }: MonthViewProps) {
  const { data: ledger, loading, error, reload, setData } = useWelfareLoad(() => window.deeri.welfare.ledgerStatus({ month }), month);
  const auto = useWelfareLoad(() => window.deeri.welfare.autoCollection(), 'auto');
  const [dialog, setDialog] = useState<CollectionDialog | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const closeViewer = useCallback(() => setViewing(null), []);

  const collection = ledger?.collection ?? null;
  const [notice, setNotice] = useFleetingText();
  // 다른 달의 취합이 진행 중이면, 그것이 끝나 요청할 수 있게 되는 때도 따라간다.
  const waiting = collection?.state === 'active' || (ledger !== null && blockingMonth(ledger) !== null);
  // 취합이 진행 중인 동안에만 다시 묻는다. 패널을 숨기면 멈춘다.
  useVisibleInterval(reload, LEDGER_STATUS_REFRESH_MS, waiting);
  const now = useNow(DEADLINE_TICK_MS, waiting);
  // 화면이 서버보다 먼저 기한을 넘겼다: 상태를 새로 받는다.
  const passed = collection?.state === 'active' && remainingAmount(collection.deadline, now) === null;
  const latestReload = useRef(reload);
  latestReload.current = reload;
  useEffect(() => {
    if (passed) latestReload.current();
  }, [passed]);

  const openDialog = (next: CollectionDialog): void => {
    setNotice(null);
    setDialog(next);
  };
  const phase = ledgerPhase({ collection });
  const viewed = ledger?.members.find(({ userId: id, signStatus }) => id === viewing && hasCollectedCapture(signStatus));
  const excluded = ledger ? ledgerExcludedText(ledger.excludedNicknames) : null;

  return (
    <LoadGuard empty={ledger === null} loading={loading} error={error} onRetry={reload}>
      {ledger && (
        <>
          <LedgerCard
            card={ledgerCard(ledger, currentMonth, now)}
            latest={collection}
            notice={notice}
            auto={auto.data}
            requestable={canRequestMonth(ledger, currentMonth)}
            requestWhy={requestWhy(ledger, currentMonth)}
            onRequest={() => openDialog('request')}
            onRecall={() => openDialog('recall')}
            ledger={{
              ready: ledger.ready,
              download: () => window.deeri.welfare.downloadLedger({ month }),
              resultText: savedText,
              notReadyCode: 'WELFARE_LEDGER_NOT_READY',
            }}
            useFeatureRequest={useWelfareRequest}
            onStale={reload}
            below={(excel) =>
              month < currentMonth &&
              ledger.members.length > 0 && (
                <SignRows
                  title={listTitle(collection, ledger.members.length)}
                  foot={excel}
                  pageRows={LEDGER_MEMBERS_PAGE_SIZE}
                  userId={userId}
                  rows={ledger.members.map((member) => ({
                    ...member,
                    meta: ledgerMemberMeta(member, phase),
                    mark: ledgerMemberMark(member, phase),
                    alertLabel: member.hasCapture ? undefined : '캡처 없음',
                    openable: hasCollectedCapture(member.signStatus),
                  }))}
                  open={{ label: VIEW_CAPTURE_LABEL, onOpen: setViewing }}
                />
              )
            }
          />
          <div>
            <p className="welfare-small">{LEDGER_SCOPE_NOTE}</p>
            {excluded && <p className="welfare-small">{excluded}</p>}
          </div>
          {viewed && collection && <MemberCaptureViewer collection={collection} member={viewed} onClose={closeViewer} />}
          <CollectionDialogs
            open={dialog}
            onOpen={setDialog}
            latest={collection}
            actions={actionsOf(month)}
            useFeatureRequest={useWelfareRequest}
            request={{
              title: `${monthNumber(month)}월 취합 요청`,
              noCaptureNote: noCaptureNote(month, currentMonth),
            }}
            people={requestPeople(ledger.members)}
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

/** 취합 (복후비 관리자만): 달마다 서명을 받고, 장부 엑셀을 받는다. */
export function DownloadScreen({ user, notice }: ScreenProps) {
  const today = kstToday();
  const currentMonth = monthOf(today);
  // 취합이 진행 중인 달에서 시작한다. 없으면 지난달(이번 달은 아직 취합할 수 없다).
  const { data: past, loading, error, reload } = useWelfareLoad(listCollections, 'collections');
  const [picked, setMonth] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const userId = user?.id ?? '';

  if (history) {
    return (
      <div className="stack">
        <CollectionHistory
          title="복리후생비 · 취합 목록"
          hint="누르면 그때의 서명과 엑셀을 봅니다."
          userId={userId}
          list={listCollections}
          scopeText={({ scope }) => monthLabel(scope)}
          source={HISTORY_SOURCE}
          onBack={() => setHistory(false)}
        />
      </div>
    );
  }
  if (past === null)
    return (
      <LoadGuard empty loading={loading} error={error} onRetry={reload}>
        {null}
      </LoadGuard>
    );
  const month = picked ?? startMonth(past.collections, shiftMonth(currentMonth, -1));
  return (
    <div className="stack">
      {notice && <Notice>{notice}</Notice>}
      {/* 조회할 수 있는 범위: 작년 1월 ~ 이번 달 */}
      <PeriodNav
        title={monthLabel(month)}
        position={monthPosition(month, currentMonth)}
        prev={{
          label: '이전 달',
          onMove: canGoPrevMonth(month, today) ? () => setMonth(shiftMonth(month, -1)) : null,
        }}
        next={{
          label: '다음 달',
          onMove: canGoNextMonth(month, today) ? () => setMonth(shiftMonth(month, 1)) : null,
        }}
        onHistory={() => setHistory(true)}
      />
      <MonthView key={month} month={month} currentMonth={currentMonth} userId={userId} />
    </div>
  );
}
