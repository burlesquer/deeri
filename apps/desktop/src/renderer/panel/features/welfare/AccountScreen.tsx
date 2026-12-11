import type { WelfareVerifyRequest } from '@deeri/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { NETWORK_ERROR_MESSAGE } from '../../../../common/result';
import {
  BALANCE_WAITING_NOTICE,
  NEEDS_BALANCE_NOTICE,
  NEEDS_REVERIFY_NOTICE,
  NEEDS_VERIFY_NOTICE,
} from '../../../../common/welfare-access';
import {
  BLOCKED_WARNING,
  loginFailuresNotice,
  MANAGER_CANNOT_UNVERIFY_NOTICE,
  NO_LOCAL_CREDENTIALS_NOTICE,
  UNVERIFY_DETAILS,
  UNVERIFY_LABEL,
  UNVERIFY_TITLE,
  unverifyOption,
  VERIFY_PROMPT,
  VERIFYING_NOTE,
} from '../../../../common/welfare-account';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import type { ScreenProps } from '../../router';
import { kstDate } from './dates';
import { NEEDS_FULL_CARD_NUMBER_NOTICE, suffixOnlyCardNumber } from './forms';
import { InfoRows, LoadGuard } from './parts';
import { VerifyForm } from './VerifyForm';
import { useWelfare, useWelfareLoad, useWelfareRequest } from './welfare-context';
import './welfare-manage.css';

/** 인증이 끝났는지 다시 묻는 간격. 패널이 보일 때만 묻는다. (끝나면 메인 프로세스가 알려 주기도 한다.) */
const POLL_MS = 3000;

/** 계정: 우리카드 인증과 그 상태. 인증과 수집은 이 PC에서 하고, 아이디와 비밀번호는 이 PC 밖으로 나가지 않는다. */
export function AccountScreen({ notice }: ScreenProps) {
  const { overview, reportError } = useWelfare();
  const [reverifying, setReverifying] = useState(false);
  const [unverifyOpen, setUnverifyOpen] = useState(false);
  const [unverifyBusy, setUnverifyBusy] = useState(false);
  const [unverifyError, setUnverifyError] = useState<string | null>(null);
  const managerNoticeId = useId();
  // 계정 화면은 인증 전에도 열리므로, 패널을 다시 열 때의 새로 고침은 아래 폴링과 따로 둔다.
  const { data: account, loading, error, reload, setData } = useWelfareLoad(() => window.deeri.welfare.account());
  const verifying = useWelfareRequest();

  const inProgress = account?.status === 'verifying';
  // 인증이 진행 중인 동안에만, 패널이 보일 때만 결과를 다시 묻는다. 숨기면 멈추고 다시 보이면 이어서 묻는다.
  useVisibleInterval(reload, POLL_MS, inProgress);

  // 인증이 끝났거나 자동 수집이 상태를 바꾸면(로그인 실패, 잠금 등) 메인 프로세스가 알려 준다.
  const latestReload = useRef(reload);
  latestReload.current = reload;
  useEffect(() => window.deeri.welfare.onChanged(() => latestReload.current()), []);

  // 진행 중이던 재인증이 성공으로 끝나면 폼을 접는다.
  const wasInProgress = useRef(false);
  useEffect(() => {
    if (wasInProgress.current && !inProgress && account && !account.lastFailure) setReverifying(false);
    wasInProgress.current = inProgress;
  }, [inProgress, account]);

  const submit = async (input: WelfareVerifyRequest): Promise<void> => {
    const started = await verifying.run(() => window.deeri.welfare.verify(input));
    if (started) return setData(started);
    // 이미 다른 인증이 돌고 있다면(WELFARE_VERIFY_IN_PROGRESS) 그 진행 상황을 따라간다.
    reload();
  };

  const closeUnverify = (): void => {
    setUnverifyOpen(false);
    setUnverifyError(null);
  };

  const unverify = async (): Promise<void> => {
    setUnverifyBusy(true);
    setUnverifyError(null);
    const result = await window.deeri.welfare.unverify().catch(() => null);
    setUnverifyBusy(false);
    if (result?.ok) {
      // 메뉴 잠금과 요약은 메인 프로세스가 두 창에 알려 맞춘다.
      setReverifying(false);
      closeUnverify();
      return setData(result.data);
    }
    setUnverifyError(result ? result.error.message : NETWORK_ERROR_MESSAGE);
    // 그사이 복후비 관리자가 됐다면(FORBIDDEN) 이 화면에 남아 이유를 보여 준다. 그 밖의 권한 문제는 알맞은 화면으로 간다.
    if (result && result.error.code !== 'FORBIDDEN') reportError(result.error.code);
  };

  const verified = account?.verified ?? null;
  const unverifying = unverifyOption(account, overview.isManager);
  const failure = !inProgress ? (account?.lastFailure ?? null) : null;
  const blocked = account?.status === 'blocked';
  const done = account?.status === 'verified';
  // 서버에는 인증돼 있는데 이 PC에 계정이 없다(새 PC, 재설치): 이 PC는 수집하지 않는다.
  const missingHere = done && account?.hasLocalCredentials === false;
  // 잠기기 전의 남은 시도 안내. 방금 실패한 문구가 이미 같은 말을 하면 겹쳐 보여 주지 않는다.
  const triesNotice = account && !blocked && failure?.reason !== 'LOGIN_FAILED' ? loginFailuresNotice(account.loginFailures) : null;
  const mustVerify = verified === null || blocked || missingHere || failure !== null;
  const showForm = account !== null && !inProgress && (mustVerify || reverifying);
  // 돌려보낸 이유는 이 화면이 스스로 말하므로 따로 띄우지 않는다: 인증 전이면 맨 위 한 줄이, 잠겼으면 경고가,
  // 잔액을 기다리는 중이면 아래 안내가 같은 말을 한다.
  const staleNotice =
    notice === NEEDS_BALANCE_NOTICE || notice === NEEDS_REVERIFY_NOTICE || notice === NEEDS_VERIFY_NOTICE;

  return (
    <div className="stack">
      {notice && !staleNotice && <Notice>{notice}</Notice>}
      <LoadGuard empty={account === null} loading={loading} error={error} onRetry={reload}>
        {blocked && !inProgress && (
          <p className="welfare-blocked" role="alert">
            <AlertMark label="수집이 멈췄습니다" />
            <span>{BLOCKED_WARNING}</span>
          </p>
        )}
        {done && !overview.balanceReady && <Notice>{BALANCE_WAITING_NOTICE}</Notice>}
        {missingHere && !inProgress && <Notice>{NO_LOCAL_CREDENTIALS_NOTICE}</Notice>}
        {verified && verified.cardNumberMasked === null && !inProgress && <Notice>{NEEDS_FULL_CARD_NUMBER_NOTICE}</Notice>}
        {verified && (
          <section className="stack stack-tight" aria-label="인증된 계정">
            <InfoRows
              rows={[
                { label: '상태', value: blocked ? '재인증 필요' : '인증됨' },
                { label: '우리카드 아이디', value: verified.cardLoginIdMasked },
                { label: '카드번호', value: verified.cardNumberMasked ?? suffixOnlyCardNumber(verified.cardSuffix) },
                { label: '인증한 날', value: kstDate(verified.verifiedAt) },
              ]}
            />
            {!inProgress && (unverifying !== 'hidden' || !showForm) && (
              <div className="row row-end">
                {unverifying !== 'hidden' && (
                  <Button
                    size="small"
                    disabled={unverifying === 'manager'}
                    aria-describedby={unverifying === 'manager' ? managerNoticeId : undefined}
                    onClick={() => setUnverifyOpen(true)}
                  >
                    {UNVERIFY_LABEL}
                  </Button>
                )}
                {!showForm && (
                  <Button size="small" onClick={() => setReverifying(true)}>
                    재인증
                  </Button>
                )}
              </div>
            )}
            {unverifying === 'manager' && !inProgress && (
              <p className="notice notice-info" id={managerNoticeId}>
                <span>{MANAGER_CANNOT_UNVERIFY_NOTICE}</span>
              </p>
            )}
          </section>
        )}
        {account && !verified && !inProgress && (
          <p>{VERIFY_PROMPT}</p>
        )}
        {inProgress && (
          <section className="welfare-card" aria-label="인증 진행" role="status">
            <p>인증하는 중입니다</p>
            <div className="verify-progress" aria-hidden="true">
              <span className="verify-progress-bar" />
            </div>
            <p className="welfare-small">{VERIFYING_NOTE}</p>
          </section>
        )}
        {failure && <Notice tone="error">{failure.message}</Notice>}
        {triesNotice && <Notice>{triesNotice}</Notice>}
        <ErrorNotice error={verifying.error} />
        {showForm && (
          <VerifyForm
            busy={verifying.busy}
            onSubmit={(input) => void submit(input)}
            onCancel={!mustVerify ? () => setReverifying(false) : undefined}
          />
        )}
      </LoadGuard>
      <ConfirmDialog
        open={unverifyOpen}
        title={UNVERIFY_TITLE}
        confirmLabel={UNVERIFY_LABEL}
        busy={unverifyBusy}
        error={unverifyError}
        onConfirm={() => void unverify()}
        onCancel={closeUnverify}
      >
        <ul className="verify-details-list welfare-small">
          {UNVERIFY_DETAILS.map((line) => (
            <li key={line}>
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </div>
  );
}
