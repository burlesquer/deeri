import { useEffect, useId, useState } from 'react';
import type { MailplugAccountView } from '../../../../common/mailplug';
import type { Result } from '../../../../common/result';
import { NEEDS_MAILPLUG_ACCOUNT_NOTICE, NEEDS_MAILPLUG_REVERIFY_NOTICE } from '../../../../common/mailplug-access';
import { useRequest } from '../../../shared/hooks/useRequest';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import type { ScreenProps } from '../../router';
import { kstDate, kstDateTime } from '../welfare/dates';
import { InfoRows, LoadGuard } from '../welfare/parts';
import { useMailplugLoad } from './useMailplug';
import '../welfare/welfare-manage.css';
import '../asana/asana.css';
import './mailplug.css';

const INTRO = '메일플러그에 로그인하면 연차 현황과 신청을 쓸 수 있습니다.';
const EXPIRED_WARNING = '메일플러그 로그인이 풀렸습니다. 다시 로그인하면 연차를 계속 쓸 수 있습니다.';
const STORED_HERE_NOTE = '이 PC에만 저장됩니다';
const LOGIN_LABEL = '브라우저로 로그인 ↗';
const GUIDE_STEPS = [
  '「브라우저로 로그인」을 누르면 Deeri 전용 Chrome 창이 열립니다.',
  '아이디 · 비밀번호 · OTP로 로그인합니다. 「로그인 상태 유지」를 꼭 체크합니다.',
  '근태 화면이 뜨면 Deeri로 돌아와 「로그인 완료」를 누릅니다. Deeri가 창을 닫고 로그인을 확인합니다.',
] as const;
const DETAILS = [
  '비밀번호와 OTP는 메일플러그 로그인 창에 직접 넣습니다. Deeri는 보지도 저장하지도 않습니다.',
  '로그인 상태는 이 PC의 Deeri 전용 Chrome 프로필에만 남고, Deeri 서버로 가지 않습니다.',
  'Chrome이 설치돼 있어야 합니다.',
] as const;
const BROWSER_TITLE = 'Chrome 창에서 로그인해 주세요';
const BROWSER_TEXT = '「로그인 상태 유지」를 체크하고 로그인한 뒤, 근태 화면이 뜨면 아래 「로그인 완료」를 눌러 주세요. Deeri가 창을 닫고 로그인을 확인합니다.';
const FINISH_LABEL = '로그인 완료';
const CHECKING_TITLE = '로그인을 확인하고 있습니다';
const CHECKING_TEXT = 'Chrome 창을 닫고, 메일플러그에서 내 정보와 연차를 불러옵니다. 잠시만 기다려 주세요.';
const SLOW_NOTE = '「로그인 완료」를 누른 뒤 확인이 끝날 때까지 30초쯤 걸릴 수 있습니다.';
const UNLINK_LABEL = '인증 해제';
const UNLINK_TITLE = '메일플러그 인증을 해제할까요?';
const UNLINK_EFFECTS = [
  '이 PC에 남은 메일플러그 로그인을 지웁니다.',
  '연차 메뉴가 다시 잠기고, 불러온 연차 자료를 지웁니다.',
  '이미 신청한 휴가와 저장한 결재선은 그대로 남습니다.',
] as const;

function LoginGuide() {
  return (
    <section className="asana-guide" aria-label="로그인하는 방법">
      <ol className="asana-guide-steps">
        {GUIDE_STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </section>
  );
}

function Details() {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  return (
    <div className="verify-details">
      <button type="button" className="verify-details-toggle" aria-expanded={open} aria-controls={regionId} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="verify-details-label">자세히</span>
      </button>
      <ul className="verify-details-list" id={regionId} hidden={!open}>
        {DETAILS.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

interface ProgressProps {
  checking: boolean;
  onCancel: () => void;
  onFinish: () => void;
}

/** 로그인 창이 열려 있거나, 「로그인 완료」를 눌러 로그인을 확인하는 동안 */
function LoginProgress({ checking, onCancel, onFinish }: ProgressProps) {
  return (
    <>
      <section className="mp-card" role="status">
        <p>{checking ? CHECKING_TITLE : BROWSER_TITLE}</p>
        <div className="verify-progress" aria-hidden="true">
          <span className="verify-progress-bar" />
        </div>
        <p className="mp-small">{checking ? CHECKING_TEXT : BROWSER_TEXT}</p>
      </section>
      <Notice>{SLOW_NOTE}</Notice>
      {!checking && (
        <div className="row row-end">
          <Button size="small" onClick={onCancel}>
            취소
          </Button>
          <Button size="small" variant="primary" onClick={onFinish}>
            {FINISH_LABEL}
          </Button>
        </div>
      )}
    </>
  );
}

interface UnlinkProps {
  onUnlinked: (account: MailplugAccountView) => void;
}

/** 인증 해제 버튼과 확인 창. 지우는 것은 이 PC의 로그인과 불러온 자료다. */
function MailplugUnlink({ onUnlinked }: UnlinkProps) {
  const [open, setOpen] = useState(false);
  const unlinking = useRequest();

  const confirm = async (): Promise<void> => {
    const result = await unlinking.run(() => window.deeri.mailplug.unlink());
    if (!result) return;
    setOpen(false);
    onUnlinked(result);
  };

  return (
    <>
      <Button size="small" onClick={() => setOpen(true)}>
        {UNLINK_LABEL}
      </Button>
      <ConfirmDialog
        open={open}
        title={UNLINK_TITLE}
        confirmLabel={UNLINK_LABEL}
        busy={unlinking.busy}
        error={unlinking.error?.message ?? null}
        onConfirm={() => void confirm()}
        onCancel={() => {
          setOpen(false);
          unlinking.clearError();
        }}
      >
        <ul className="verify-details-list welfare-small">
          {UNLINK_EFFECTS.map((line) => (
            <li key={line}>
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </>
  );
}

/**
 * 계정: 메일플러그 로그인의 상태. 로그인은 따로 뜨는 Chrome 창에서 사용자가 직접 하고,
 * 이 화면은 창을 띄우고 결과를 보여 주기만 한다. 비밀번호는 이 앱을 거치지 않는다.
 */
export function MailplugAccountScreen({ notice, navigate }: ScreenProps) {
  const { data: loaded, loading, error, reload } = useMailplugLoad(navigate, () => window.deeri.mailplug.account(), 'account');
  // 버튼의 응답으로 받은 새 값. 다시 불러온 값이 오면 그것을 따른다.
  const [fresh, setFresh] = useState<MailplugAccountView | null>(null);
  const acting = useRequest();
  useEffect(() => setFresh(null), [loaded]);

  const account = fresh ?? loaded;
  const verified = account?.verified ?? null;
  const expired = account?.status === 'expired';
  const inProgress = account !== null && account.phase !== 'idle';

  const act = async (call: () => Promise<Result<MailplugAccountView>>): Promise<void> => {
    const result = await acting.run(call);
    if (result) setFresh(result);
    // 실패했어도(예: Chrome 없음) 상태는 새로 받는다.
    else reload();
  };

  // 돌려보낸 이유는 이 화면이 스스로 말한다.
  const staleNotice = notice === NEEDS_MAILPLUG_ACCOUNT_NOTICE || notice === NEEDS_MAILPLUG_REVERIFY_NOTICE;
  const problem = account?.problem && !inProgress && !acting.error ? account.problem : null;
  const loginButton = (
    <div className="verify-actions">
      <p className="verify-stored">{STORED_HERE_NOTE}</p>
      <Button variant="primary" busy={acting.busy} busyLabel="여는 중" onClick={() => void act(() => window.deeri.mailplug.login())}>
        {LOGIN_LABEL}
      </Button>
    </div>
  );

  return (
    <div className="stack">
      {notice && !staleNotice && <Notice>{notice}</Notice>}
      <LoadGuard empty={account === null} loading={loading} error={error} onRetry={reload}>
        {inProgress && account && (
          <LoginProgress
            checking={account.phase === 'checking'}
            onCancel={() => void act(() => window.deeri.mailplug.cancelLogin())}
            onFinish={() => void act(() => window.deeri.mailplug.finishLogin())}
          />
        )}
        {!inProgress && account && (
          <>
            {expired && (
              <p className="welfare-blocked" role="alert">
                <AlertMark label="재인증이 필요합니다" />
                <span>{EXPIRED_WARNING}</span>
              </p>
            )}
            {problem && <Notice tone="error">{problem}</Notice>}
            <ErrorNotice error={acting.error} />
            {!verified && <p>{INTRO}</p>}
            {verified && (
              <section className="stack stack-tight" aria-label="인증된 계정">
                <InfoRows
                  rows={[
                    { label: '상태', value: expired ? '재인증 필요' : '인증됨' },
                    { label: '이름', value: [verified.name, verified.position].filter(Boolean).join(' ') },
                    { label: '소속', value: verified.department || '-' },
                    { label: '인증한 날', value: kstDate(verified.verifiedAt) },
                    { label: '마지막 확인', value: kstDateTime(verified.checkedAt) },
                  ]}
                />
                {!expired && (
                  <div className="row row-end">
                    <MailplugUnlink
                      onUnlinked={(next) => {
                        acting.clearError();
                        setFresh(next);
                      }}
                    />
                    <Button size="small" busy={acting.busy} busyLabel="여는 중" onClick={() => void act(() => window.deeri.mailplug.login())}>
                      재인증
                    </Button>
                  </div>
                )}
              </section>
            )}
            {!verified && <LoginGuide />}
            {(!verified || expired) && loginButton}
            {(!verified || expired) && <Details />}
          </>
        )}
      </LoadGuard>
    </div>
  );
}
