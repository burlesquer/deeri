import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ASANA_LIMITS, ASANA_TOKEN_PAGE_URL, asanaVerifySchema, type AsanaAccountView } from '../../../../common/asana';
import { NEEDS_ASANA_ACCOUNT_NOTICE, NEEDS_ASANA_REVERIFY_NOTICE } from '../../../../common/asana-access';
import { firstError } from '../../../../common/validation';
import { useRequest } from '../../../shared/hooks/useRequest';
import { AuthMark } from '../../../shared/ui/AuthMark';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { CancelButton } from '../../../shared/ui/CancelButton';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { Notice } from '../../../shared/ui/Notice';
import { TextField } from '../../../shared/ui/TextField';
import type { ScreenProps } from '../../router';
import { AsanaUnlink } from './AsanaUnlink';
import { kstDate } from '../welfare/dates';
import { InfoRows, LoadGuard } from '../welfare/parts';
import { useAsanaLoad } from './useAsana';
import '../welfare/welfare-manage.css';
import './asana.css';

const INTRO = '아사나 토큰을 등록하면 회의실 예약을 쓸 수 있습니다.';
const REVERIFY_WARNING = '토큰 확인이 필요합니다. 다시 인증하면 회의실 예약을 계속 쓸 수 있습니다.';
const STORED_HERE_NOTE = '이 PC에만 저장됩니다';
const REVERIFY_TITLE = '재인증';
const GUIDE_STEPS = [
  '「새 토큰 생성」을 누르고 이름을 적어 만듭니다. (예: Deeri)',
  '토큰은 한 번만 보입니다. 복사해서 아래에 붙여 넣습니다.',
] as const;
const DETAILS = [
  '인증을 누르면 토큰으로 내 정보를 불러와 확인합니다.',
  '토큰은 암호화해서 이 PC에만 두고, Deeri 서버로 보내지 않습니다.',
  '회의실 조회와 예약은 이 토큰으로, 내 이름으로 이뤄집니다.',
] as const;

/** 토큰을 받는 방법. 주소는 메인 프로세스가 기본 브라우저로 연다. */
function TokenGuide() {
  return (
    <section className="asana-guide" aria-label="토큰 받는 방법">
      <ol className="asana-guide-steps">
        <li>
          아사나 개발자 콘솔을 엽니다.
          <span className="asana-guide-url">{ASANA_TOKEN_PAGE_URL}</span>
        </li>
        {GUIDE_STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="row">
        <Button size="small" onClick={() => window.deeri.asana.openTokenPage()}>
          개발자 콘솔 열기 ↗
        </Button>
      </div>
    </section>
  );
}

function Details() {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  return (
    <div className="verify-details">
      <button
        type="button"
        className="verify-details-toggle"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen(!open)}
      >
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

interface TokenFormProps {
  label: string;
  busy: boolean;
  onSubmit: (token: string) => void;
  /** 재인증이면 그만둘 수 있다: 제목 줄과 「취소」가 보인다. */
  onCancel?: () => void;
  /** 토큰을 다시 넣는 사람에게: 입력칸 위에 개발자 콘솔로 가는 줄을 둔다(처음 등록할 때는 TokenGuide가 안내한다). */
  withConsole?: boolean;
}

/** 토큰 입력 폼. 보낸 토큰은 화면 상태에 남기지 않는다. */
function TokenForm({ label, busy, onSubmit, onCancel, withConsole }: TokenFormProps) {
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const problem = firstError(asanaVerifySchema, { token });
    setError(problem);
    if (problem) return;
    const sent = token.trim();
    setToken('');
    onSubmit(sent);
  };

  return (
    <form className="stack stack-tight" onSubmit={submit} noValidate>
      {onCancel && <FormTitle title={REVERIFY_TITLE} />}
      {withConsole && (
        <div className="verify-actions asana-console-row">
          <Button variant="primary" onClick={() => window.deeri.asana.openTokenPage()}>
            개발자 콘솔 열기 ↗
          </Button>
        </div>
      )}
      <TextField
        label={label}
        type="password"
        value={token}
        onChange={setToken}
        error={error}
        maxLength={ASANA_LIMITS.tokenMax}
        autoComplete="off"
        disabled={busy}
      />
      <div className="verify-actions">
        <p className="verify-stored">{STORED_HERE_NOTE}</p>
        {onCancel && <CancelButton dirty={token !== ''} busy={busy} onCancel={onCancel} />}
        <Button type="submit" variant="primary" busy={busy} busyLabel="확인 중">
          인증
        </Button>
      </div>
      <Details />
    </form>
  );
}

/** 계정: 아사나 토큰의 등록과 상태. 토큰은 메인 프로세스까지만 가고, 이 화면은 가린 값만 받는다. */
export function AsanaAccountScreen({ notice, navigate }: ScreenProps) {
  const { data: loaded, loading, error, reload } = useAsanaLoad(navigate, () => window.deeri.asana.account(), 'account');
  // 인증 응답으로 받은 새 값. 다시 불러온 값이 오면 그것을 따른다.
  const [fresh, setFresh] = useState<AsanaAccountView | null>(null);
  const [reverifying, setReverifying] = useState(false);
  // 방금 끝낸 일을 한 줄로 알려 준다.
  const verifying = useRequest();

  useEffect(() => setFresh(null), [loaded]);
  // 회의실 화면이 토큰이 막힌 것을 알아채면 메인 프로세스가 알려 준다.
  const latestReload = useRef(reload);
  latestReload.current = reload;
  useEffect(() => window.deeri.asana.onChanged(() => latestReload.current()), []);

  const account = fresh ?? loaded;
  const verified = account?.verified ?? null;
  const invalid = account?.status === 'invalid';
  const mustVerify = account !== null && (verified === null || invalid);
  const showForm = account !== null && (mustVerify || reverifying);

  const submit = async (token: string): Promise<void> => {
    const result = await verifying.run(() => window.deeri.asana.verify({ token }));
    if (!result) return;
    setFresh(result);
    setReverifying(false);
  };

  const unlinked = (next: AsanaAccountView): void => {
    verifying.clearError();
    setFresh(next);
    setReverifying(false);
  };

  // 돌려보낸 이유는 이 화면이 스스로 말한다: 등록 전이면 첫 줄이, 막혔으면 경고가 같은 말을 한다.
  const staleNotice = notice === NEEDS_ASANA_ACCOUNT_NOTICE || notice === NEEDS_ASANA_REVERIFY_NOTICE;

  return (
    <div className="stack">
      {notice && !staleNotice && <Notice>{notice}</Notice>}
      <LoadGuard empty={account === null} loading={loading} error={error} onRetry={reload}>
        {invalid && (
          <p className="welfare-blocked" role="alert">
            <AuthMark label="토큰 확인이 필요합니다" />
            <span>{REVERIFY_WARNING}</span>
          </p>
        )}
        {account && !verified && <p>{INTRO}</p>}
        {verified && (
          <section className="stack stack-tight" aria-label="인증된 계정">
            <InfoRows
              rows={[
                { label: '상태', value: invalid ? '재인증 필요' : '인증됨' },
                { label: '아사나 이름', value: verified.name },
                { label: '이메일', value: verified.email ?? '-' },
                { label: '워크스페이스', value: verified.workspaceName || '-' },
                { label: '토큰', value: verified.tokenMasked },
                { label: '인증한 날', value: kstDate(verified.verifiedAt) },
              ]}
            />
            {!showForm && (
              <div className="row row-end">
                <AsanaUnlink onUnlinked={unlinked} />
                <Button
                  size="small"
                  onClick={() => {
                    setReverifying(true);
                  }}
                >
                  재인증
                </Button>
              </div>
            )}
          </section>
        )}
        {showForm && !verified && <TokenGuide />}
        <ErrorNotice error={verifying.error} />
        {showForm && (
          <TokenForm
            label={verified ? '새 아사나 토큰' : '아사나 토큰'}
            busy={verifying.busy}
            onSubmit={(token) => void submit(token)}
            onCancel={!mustVerify ? () => setReverifying(false) : undefined}
            withConsole={verified !== null}
          />
        )}
      </LoadGuard>
    </div>
  );
}
