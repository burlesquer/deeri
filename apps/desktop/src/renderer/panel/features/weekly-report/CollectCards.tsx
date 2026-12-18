import type { AutoCollectionDto, WeeklyReportTeamDto } from '@deeri/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { WeeklyReportLedgerInput } from '../../../../common/weekly-report-payloads';
import { useFleetingText } from '../../../shared/hooks/useFleetingText';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { WHY } from '../../why';
import { autoCardNote } from '../collections/auto-form';
import { CollectCard } from '../collections/CollectCard';
import { blockingWeek, collectCard, compileCard, ledgerResultText, requestPeople } from './collect-cards';
import { useWeeklyRequest } from './weekly-context';

type LedgerKind = WeeklyReportLedgerInput['kind'];

export interface CollectCardsProps {
  team: WeeklyReportTeamDto;
  now: number;
  /** 서버에 보낼 주. 이번 주면 undefined */
  week: string | undefined;
  /** 요청·회수 창에서 한 일의 결과 */
  notice: string | null;
  /** 자동 취합 요청의 설정. 켜져 있으면 직접 요청할 수 없다. 아직 모르면 null */
  auto: AutoCollectionDto | null;
  onRequest: () => void;
  onRecall: () => void;
  onCompile: () => void;
  /** 그사이 받을 수 없게 된 엑셀이 있다: 새로 받는다. */
  onStale: () => void;
  /** 카드 아래의 팀원 목록. 「정리하기」「개인별 엑셀」「최종 엑셀」을 받아 목록 머리에 놓는다. */
  below: (side: ReactNode) => ReactNode;
}

/** 취합 카드(요청·회수)와, 그 아래 목록 머리에 놓이는 「정리하기」「개인별 엑셀」「최종 엑셀」 */
export function CollectCards({ team, now, week, notice, auto, onRequest, onRecall, onCompile, onStale, below }: CollectCardsProps) {
  const downloading = useWeeklyRequest();
  const [asked, setAsked] = useState<LedgerKind>('detail');
  const [saved, setSaved] = useFleetingText();
  const compile = compileCard(team);
  const { collection } = team.week;

  const notReady = downloading.error?.code === 'WEEKLY_REPORT_LEDGER_NOT_READY';
  const latestStale = useRef(onStale);
  latestStale.current = onStale;
  useEffect(() => {
    if (notReady) latestStale.current();
  }, [notReady]);

  const download = async (kind: LedgerKind): Promise<void> => {
    setSaved(null);
    setAsked(kind);
    const result = await downloading.run(() => window.deeri.weeklyReport.downloadLedger({ week, kind }));
    if (result) setSaved(ledgerResultText(result));
  };
  const openDialog = (open: () => void): void => {
    setSaved(null);
    downloading.clearError();
    open();
  };
  const ledgerButton = (kind: LedgerKind, label: string, ready: boolean, primary: boolean, why: string) => (
    <Button
      size="small"
      variant={primary ? 'primary' : 'default'}
      disabled={!ready || downloading.busy}
      why={ready ? undefined : why}
      busy={downloading.busy && asked === kind}
      busyLabel="받는 중"
      onClick={() => void download(kind)}
    >
      {label}
    </Button>
  );
  const card = collectCard(team, now);
  const autoNote = autoCardNote(auto);
  const autoNotes = autoNote === null ? [] : [autoNote];
  // 다른 주의 취합이 진행 중이면 요청할 수 없다. 카드가 어느 주인지 말한다.
  const blocked = blockingWeek(team) !== null;
  const requestWhy = autoNote !== null ? WHY.autoOn : blocked ? WHY.weeklyOtherWeek : undefined;
  const side = (
    <>
      <Button
        size="small"
        variant={team.detailReady && !team.finalReady ? 'primary' : 'default'}
        disabled={!compile.openable}
        why={compile.openWhy}
        onClick={() => openDialog(onCompile)}
      >
        정리하기
      </Button>
      {ledgerButton('detail', '개인별 엑셀', team.detailReady, false, WHY.ledgerNotReady)}
      {ledgerButton('final', '최종 엑셀', team.finalReady, team.finalReady, compile.finalWhy)}
    </>
  );

  return (
    <>
      <CollectCard
        card={{ ...card, notes: [...card.notes, ...compile.notes, ...autoNotes] }}
        onRecall={collection?.state === 'active' ? () => openDialog(onRecall) : null}
        actions={
          requestPeople(team.members).length > 0 && (
            <Button
              variant={collection || !team.week.isCurrent || requestWhy !== undefined ? 'default' : 'primary'}
              aria-haspopup="dialog"
              disabled={downloading.busy || requestWhy !== undefined}
              why={requestWhy}
              onClick={() => openDialog(onRequest)}
            >
              취합 요청
            </Button>
          )
        }
      >
        <ErrorNotice error={downloading.error} />
        {saved && <Notice>{saved}</Notice>}
        {notice && !saved && !downloading.error && <Notice>{notice}</Notice>}
      </CollectCard>
      {below(side)}
    </>
  );
}
