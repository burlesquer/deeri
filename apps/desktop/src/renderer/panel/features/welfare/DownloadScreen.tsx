import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ledgerFileName } from '../../../../common/file-name';
import type { LedgerSaveResult } from '../../../../common/payloads';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { ListHead } from '../../../shared/ui/ListHead';
import { Notice } from '../../../shared/ui/Notice';
import { Pager } from '../../../shared/ui/Pager';
import type { ScreenProps } from '../../router';
import { canGoNextMonth, canGoPrevMonth, kstToday, monthOf, shiftMonth } from './dates';
import { LEDGER_SCOPE_NOTE, ledgerResultText } from './labels';
import {
  LEDGER_MEMBERS_PAGE_SIZE,
  LEDGER_STATUS_REFRESH_MS,
  ledgerBlocker,
  ledgerExcludedText,
  ledgerMemberState,
  ledgerProgressText,
  showsLedgerMembers,
} from './ledger-status';
import { LoadGuard, MonthNav } from './parts';
import { DEADLINE_TICK_MS } from './sign-deadline';
import { useNow } from './useNow';
import { useWelfareLoad, useWelfareRequest } from './welfare-context';
import './welfare-manage.css';

const FIRST_PAGE = 1;

/**
 * 다운로드 (복후비 관리자만): 월별 장부 엑셀. 파일은 메인 프로세스가 저장 창에서 고른 자리에 쓴다.
 * 끝난 달이고, 서명을 기다리는 사람이 없을 때만 받을 수 있다. 기다리는 동안에는 누가 남았는지 보여 준다.
 */
export function DownloadScreen({ user, notice }: ScreenProps) {
  const today = kstToday();
  const currentMonth = monthOf(today);
  // 이번 달 장부는 아직 받을 수 없으므로 지난달에서 시작한다.
  const [month, setMonth] = useState(() => shiftMonth(currentMonth, -1));
  const [page, setPage] = useState(FIRST_PAGE);
  const [result, setResult] = useState<LedgerSaveResult | null>(null);
  const status = useWelfareLoad(() => window.deeri.welfare.ledgerStatus({ month }), month);
  const downloading = useWelfareRequest();

  const ledger = status.data;
  const waiting = ledger !== null && showsLedgerMembers(ledger, currentMonth);
  // 기다리는 동안에만 다시 묻는다: 모두 끝나면 버튼이 저절로 열린다. 패널을 숨기면 멈춘다.
  useVisibleInterval(status.reload, LEDGER_STATUS_REFRESH_MS, waiting);
  const now = useNow(DEADLINE_TICK_MS, waiting);

  // 그사이 누가 다시 막게 됐으면(WELFARE_LEDGER_NOT_READY) 서버의 설명을 보여 주고 상태를 새로 받는다.
  const notReady = downloading.error?.code === 'WELFARE_LEDGER_NOT_READY';
  const reloadStatus = useRef(status.reload);
  reloadStatus.current = status.reload;
  useEffect(() => {
    if (notReady) reloadStatus.current();
  }, [notReady]);

  const changeMonth = (delta: -1 | 1): void => {
    setMonth(shiftMonth(month, delta));
    setPage(FIRST_PAGE);
    setResult(null);
    downloading.clearError();
  };

  const download = async (): Promise<void> => {
    setResult(null);
    const saved = await downloading.run(() => window.deeri.welfare.downloadLedger({ month }));
    if (saved) setResult(saved);
  };

  const paged = paginate(waiting && ledger ? ledger.members : [], page, LEDGER_MEMBERS_PAGE_SIZE);
  const blocker = ledger ? ledgerBlocker(ledger, currentMonth) : null;
  const excluded = ledger ? ledgerExcludedText(ledger.excludedNicknames) : null;
  const showsProgress = ledger !== null && month < currentMonth && ledger.members.length > 0;

  return (
    <div className="stack">
      {notice && <Notice>{notice}</Notice>}
      {/* 조회할 수 있는 범위: 작년 1월 ~ 이번 달 */}
      <MonthNav month={month} canPrev={canGoPrevMonth(month, today)} canNext={canGoNextMonth(month, today)} onChange={changeMonth} />
      <section className="welfare-card" aria-label="받을 파일">
        <p className="welfare-small">파일 이름</p>
        <p className="download-name">{ledgerFileName(month, user?.team)}</p>
        <p className="welfare-small">{LEDGER_SCOPE_NOTE}</p>
      </section>
      <LoadGuard empty={ledger === null} loading={status.loading} error={status.error} onRetry={status.reload}>
        {ledger && (
          <section className="welfare-list" aria-label="서명 상태">
            {showsProgress && (
              <ListHead title={ledgerProgressText(ledger.members)} live>
                {waiting && <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="팀원" />}
              </ListHead>
            )}
            {waiting && (
              <ul
                className="tx-list"
                data-paged={paged.pageCount > 1 || undefined}
                style={{ '--page-rows': LEDGER_MEMBERS_PAGE_SIZE } as CSSProperties}
              >
                {paged.items.map((member) => (
                  <li className="tx" key={member.userId}>
                    <span className="tx-merchant" title={member.nickname}>
                      {member.nickname}
                    </span>
                    <span className="ledger-state" data-blocking={member.blocking || undefined}>
                      {ledgerMemberState(member, ledger.missingDeadline, now)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {blocker && (
              <p className="welfare-small" role="status">
                {blocker}
              </p>
            )}
            {excluded && <p className="welfare-small">{excluded}</p>}
          </section>
        )}
      </LoadGuard>
      <ErrorNotice error={downloading.error} />
      {result && (
        <Notice>
          {result.fileName ? `${result.fileName}: ` : ''}
          {ledgerResultText(result)}
        </Notice>
      )}
      <Button
        variant="primary"
        disabled={ledger?.ready !== true}
        busy={downloading.busy}
        busyLabel="받는 중"
        onClick={() => void download()}
      >
        엑셀 다운로드
      </Button>
    </div>
  );
}
