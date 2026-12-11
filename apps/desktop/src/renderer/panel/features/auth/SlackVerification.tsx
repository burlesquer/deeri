import { slackIdSchema, verificationCodeSchema, type VerificationPurpose } from '@deeri/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { firstError } from '../../../../common/validation';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { TextField } from '../../../shared/ui/TextField';
import { formatCountdown, remainingSeconds, RESEND_DELAY_SECONDS } from './verification-timer';

export interface SlackVerificationProps {
  purpose: VerificationPurpose;
  slackId: string;
  onSlackIdChange: (value: string) => void;
  verified: boolean;
  onVerified: () => void;
  /** 인증을 마친 뒤 슬랙 아이디를 고치려 할 때: 인증을 취소한다. */
  onReset: () => void;
}

interface SentState {
  expiresAt: number;
  resendAt: number;
  devCode: string | null;
}

const TICK_MS = 1000;
const MS_PER_SECOND = 1000;

/** 1초마다 현재 시각을 돌려준다. active가 아니면 멈춘다. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    // 멈춰 있던 동안의 옛 시각으로 남은 시간을 계산하지 않도록 바로 맞춘다.
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

/** 슬랙 멤버 아이디로 인증번호를 받고 확인하는 단계. 회원가입과 비밀번호 찾기가 함께 쓴다. */
export function SlackVerification(props: SlackVerificationProps) {
  const { purpose, slackId, onSlackIdChange, verified, onVerified, onReset } = props;
  const [sent, setSent] = useState<SentState | null>(null);
  const [code, setCode] = useState('');
  const [slackError, setSlackError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const sending = useRequest();
  const confirming = useRequest();
  const now = useNow(sent !== null && !verified);

  const expiresIn = sent ? remainingSeconds(sent.expiresAt, now) : 0;
  const resendIn = sent ? remainingSeconds(sent.resendAt, now) : 0;
  const expired = sent !== null && expiresIn === 0;

  const requestCode = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    const invalid = firstError(slackIdSchema, slackId);
    setSlackError(invalid);
    if (invalid) return;
    confirming.clearError();
    const result = await sending.run(() =>
      window.deeri.auth.requestVerification({ slackId: slackId.trim(), purpose }),
    );
    if (!result) return;
    const sentAt = Date.now();
    setCode('');
    setCodeError(null);
    setSent({
      expiresAt: sentAt + result.expiresInSeconds * MS_PER_SECOND,
      resendAt: sentAt + RESEND_DELAY_SECONDS * MS_PER_SECOND,
      devCode: result.devCode ?? null,
    });
  };

  const confirmCode = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const invalid = firstError(verificationCodeSchema, code);
    setCodeError(invalid);
    if (invalid) return;
    const result = await confirming.run(() =>
      window.deeri.auth.confirmVerification({ slackId: slackId.trim(), purpose, code: code.trim() }),
    );
    if (result) onVerified();
  };

  if (verified) {
    return (
      <div className="stack">
        <TextField
          label="Slack 멤버 ID"
          value={slackId}
          onChange={onSlackIdChange}
          readOnly
          addon={
            <Button
              onClick={() => {
                setSent(null);
                setCode('');
                onReset();
              }}
            >
              아이디 수정
            </Button>
          }
        />
        <Notice>슬랙 인증을 마쳤습니다.</Notice>
      </div>
    );
  }

  return (
    <div className="stack">
      <form className="stack" onSubmit={requestCode} noValidate>
        <TextField
          label="Slack 멤버 ID"
          value={slackId}
          onChange={(value) => {
            onSlackIdChange(value.toUpperCase());
            setSlackError(null);
          }}
          error={slackError}
          hint="Slack 프로필 > 더 보기 > 멤버 아이디 복사 (예: U012AB3CD)"
          placeholder="U012AB3CD"
          autoComplete="off"
          disabled={sending.busy || sent !== null}
          autoFocus
          addon={
            sent === null ? (
              <Button type="submit" busy={sending.busy} busyLabel="보내는 중">
                인증번호 받기
              </Button>
            ) : (
              <Button onClick={() => setSent(null)} disabled={sending.busy || confirming.busy}>
                아이디 수정
              </Button>
            )
          }
        />
        <ErrorNotice error={sending.error} />
      </form>

      {sent && (
        <form className="stack" onSubmit={confirmCode} noValidate>
          <Notice>TMT 봇이 슬랙 DM으로 인증번호를 보냈습니다</Notice>
          {sent.devCode && <Notice tone="dev">인증번호 {sent.devCode}</Notice>}
          <TextField
            label="인증번호 6자리"
            value={code}
            onChange={(value) => {
              setCode(value);
              setCodeError(null);
            }}
            error={codeError}
            inputMode="numeric"
            maxLength={6}
            autoComplete="one-time-code"
            disabled={confirming.busy || expired}
            autoFocus
            addon={
              <Button type="submit" variant="primary" busy={confirming.busy} disabled={expired}>
                확인
              </Button>
            }
          />
          <div className="row row-between">
            <p className="countdown" role="timer" aria-live="off">
              {expired
                ? '인증번호가 만료되었습니다. 다시 받아 주세요.'
                : `남은 시간 ${formatCountdown(expiresIn)}`}
            </p>
            <Button
              size="small"
              onClick={() => void requestCode()}
              disabled={resendIn > 0}
              busy={sending.busy}
              busyLabel="보내는 중"
            >
              {resendIn > 0 ? `다시 보내기 (${resendIn}초)` : '다시 보내기'}
            </Button>
          </div>
          <ErrorNotice error={confirming.error} />
        </form>
      )}
    </div>
  );
}
