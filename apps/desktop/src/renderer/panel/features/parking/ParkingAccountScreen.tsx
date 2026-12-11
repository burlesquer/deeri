import { useEffect, useId, useState } from 'react';
import type { ParkingAccountView } from '../../../../common/parking';
import { NEEDS_PARKING_ACCOUNT_NOTICE, NEEDS_PARKING_REVERIFY_NOTICE } from '../../../../common/parking-access';
import type { Result } from '../../../../common/result';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import type { ScreenProps } from '../../router';
import { kstDate, kstDateTime } from '../welfare/dates';
import { InfoRows, LoadGuard } from '../welfare/parts';
import { PARKING_ACCOUNT_MATTERS_NOTE, PARKING_MANAGER_CANNOT_UNLINK_NOTICE } from './parking-view';
import { useParkingLoad, useParkingRequest, useParkingScope } from './useParking';
import '../welfare/welfare-manage.css';
import '../asana/asana.css';
import '../mailplug/mailplug.css';

const INTRO = '아이파킹 멤버스에 로그인하면 팀원들이 주차 할인권을 신청하고 현황을 볼 수 있습니다.';
const EXPIRED_WARNING = '아이파킹 로그인이 풀렸습니다. 다시 로그인하면 팀원들이 주차를 계속 쓸 수 있습니다.';
const STORED_HERE_NOTE = '이 PC에만 저장됩니다';
const LOGIN_LABEL = '브라우저로 로그인 ↗';
const UNLINK_LABEL = '인증 해제';
const GUIDE_STEPS = [
  '「브라우저로 로그인」을 누르면 Deeri 전용 Chrome 창이 열립니다.',
  '아이파킹 멤버스에 아이디 · 비밀번호로 로그인합니다. 「자동 로그인」을 꼭 체크합니다.',
  '로그인을 마치면 Deeri로 돌아와 「로그인 완료」를 누릅니다. Deeri가 창을 닫고 로그인을 확인합니다.',
] as const;
const DETAILS = [
  '아이디와 비밀번호는 아이파킹 로그인 창에 직접 넣습니다. Deeri는 보지도 저장하지도 않습니다.',
  '로그인 상태는 이 PC의 Deeri 전용 Chrome 프로필에만 남습니다.',
  '할인권 현황(매장 · 주차장 · 잔여 수량)만 Deeri 서버에 올라가 팀원이 봅니다.',
  'Chrome이 설치돼 있어야 합니다.',
] as const;
const BROWSER_TITLE = 'Chrome 창에서 로그인해 주세요';
const BROWSER_TEXT = '「자동 로그인」을 체크하고 로그인한 뒤 아래 「로그인 완료」를 눌러 주세요. Deeri가 창을 닫고 로그인을 확인합니다.';
const FINISH_LABEL = '로그인 완료';
const CHECKING_TITLE = '로그인을 확인하고 있습니다';
const CHECKING_TEXT = 'Chrome 창을 닫고, 아이파킹에서 매장과 할인권 현황을 불러옵니다. 30초쯤 걸릴 수 있습니다.';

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

/** 로그인 창이 열려 있거나, 「로그인 완료」를 눌러 로그인을 확인하는 동안. 확인을 시작하면 멈출 수 없다. */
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

interface VerifiedProps {
  verified: NonNullable<ParkingAccountView['verified']>;
  expired: boolean;
  busy: boolean;
  onLogin: () => void;
}

/** 인증된 계정. 주차 관리자는 인증을 해제할 수 없다: 꺼진 버튼과 그 이유를 함께 보여 준다. */
function VerifiedAccount({ verified, expired, busy, onLogin }: VerifiedProps) {
  const noticeId = useId();
  return (
    <section className="stack stack-tight" aria-label="인증된 계정">
      <InfoRows
        rows={[
          { label: '상태', value: expired ? '재인증 필요' : '인증됨' },
          { label: '매장', value: verified.store || '-' },
          { label: '주차장', value: verified.parkingLot || '-' },
          { label: '인증한 날', value: kstDate(verified.verifiedAt) },
          { label: '마지막 확인', value: kstDateTime(verified.checkedAt) },
        ]}
      />
      {!expired && (
        <>
          <div className="row row-end">
            <Button size="small" disabled aria-describedby={noticeId}>
              {UNLINK_LABEL}
            </Button>
            <Button size="small" busy={busy} busyLabel="여는 중" onClick={onLogin}>
              재인증
            </Button>
          </div>
          <p className="notice notice-info" id={noticeId}>
            <span>{PARKING_MANAGER_CANNOT_UNLINK_NOTICE}</span>
          </p>
        </>
      )}
    </section>
  );
}

/**
 * 계정(주차 관리자만): 아이파킹 멤버스 로그인의 상태. 로그인은 따로 뜨는 Chrome 창에서 주차 관리자가 직접 하고,
 * 이 화면은 창을 띄우고 결과를 보여 주기만 한다. 아이디와 비밀번호는 이 앱을 거치지 않는다.
 */
export function ParkingAccountScreen({ notice, navigate, user }: ScreenProps) {
  const scope = useParkingScope('parking-account', user, navigate);
  const { data: loaded, loading, error, reload } = useParkingLoad(scope, () => window.deeri.parking.account(), 'account');
  // 버튼의 응답으로 받은 새 값. 다시 불러온 값이 오면 그것을 따른다.
  const [fresh, setFresh] = useState<ParkingAccountView | null>(null);
  const acting = useParkingRequest(scope);
  useEffect(() => setFresh(null), [loaded]);

  const account = fresh ?? loaded;
  const verified = account?.verified ?? null;
  const expired = account?.status === 'expired';
  const inProgress = account !== null && account.phase !== 'idle';

  const act = async (call: () => Promise<Result<ParkingAccountView>>): Promise<void> => {
    const result = await acting.run(call);
    if (result) setFresh(result);
    // 실패했어도(예: Chrome 없음) 상태는 새로 받는다.
    else reload();
  };
  const login = (): void => void act(() => window.deeri.parking.login());

  // 돌려보낸 이유는 이 화면이 스스로 말한다.
  const staleNotice = notice === NEEDS_PARKING_ACCOUNT_NOTICE || notice === NEEDS_PARKING_REVERIFY_NOTICE;
  const problem = account?.problem && !inProgress && !acting.error ? account.problem : null;
  const needsLogin = !verified || expired;

  return (
    <div className="stack">
      {notice && !staleNotice && <Notice>{notice}</Notice>}
      <LoadGuard empty={account === null} loading={loading} error={error} onRetry={reload}>
        {inProgress && account && (
          <LoginProgress
            checking={account.phase === 'checking'}
            onCancel={() => void act(() => window.deeri.parking.cancelLogin())}
            onFinish={() => void act(() => window.deeri.parking.finishLogin())}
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
            {verified && <VerifiedAccount verified={verified} expired={expired} busy={acting.busy} onLogin={login} />}
            {!verified && <LoginGuide />}
            {needsLogin && (
              <div className="verify-actions">
                <p className="verify-stored">{STORED_HERE_NOTE}</p>
                <Button variant="primary" busy={acting.busy} busyLabel="여는 중" onClick={login}>
                  {LOGIN_LABEL}
                </Button>
              </div>
            )}
          </>
        )}
        {/* 이 계정이 왜 중요한지는 로그인하는 동안에도 늘 보인다. */}
        <p className="mp-small">{PARKING_ACCOUNT_MATTERS_NOTE}</p>
        {!inProgress && needsLogin && <Details />}
      </LoadGuard>
    </div>
  );
}
