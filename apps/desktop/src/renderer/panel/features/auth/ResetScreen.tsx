import { passwordSchema } from '@deeri/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { firstError } from '../../../../common/validation';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { TextField } from '../../../shared/ui/TextField';
import type { ScreenProps } from '../../router';
import { SlackVerification } from './SlackVerification';

const RESET_DONE_NOTICE = '비밀번호를 바꿨습니다. 새 비밀번호로 로그인해 주세요.';
const PASSWORD_MISMATCH_MESSAGE = '비밀번호가 서로 다릅니다.';

export function ResetScreen({ navigate }: ScreenProps) {
  const [slackId, setSlackId] = useState('');
  const [verified, setVerified] = useState(false);
  /** 인증을 처음부터 다시 할 때마다 올라간다. 이미 쓴 인증번호 화면이 남지 않게 한다. */
  const [attempt, setAttempt] = useState(0);
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string | null; passwordConfirm?: string | null }>({});
  const request = useRequest();

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const invalid = {
      password: firstError(passwordSchema, password),
      passwordConfirm: password === passwordConfirm ? null : PASSWORD_MISMATCH_MESSAGE,
    };
    setErrors(invalid);
    if (invalid.password || invalid.passwordConfirm) return;
    const done = await request.run(() => window.deeri.auth.resetPassword({ newPassword: password }));
    if (done) navigate('login', RESET_DONE_NOTICE);
  };

  // 인증이 만료됐다는 응답을 받으면 인증부터 다시 하게 한다.
  const verificationLost = request.error?.code === 'VERIFICATION_TOKEN_INVALID';
  useEffect(() => {
    if (!verificationLost) return;
    setVerified(false);
    setAttempt((value) => value + 1);
  }, [verificationLost]);

  return (
    <div className="stack">
      {/* 어떤 슬랙 아이디에 계정이 있는지는 드러내지 않는 문구만 쓴다. */}
      <p>슬랙 인증을 마치면 새 비밀번호를 정할 수 있습니다.</p>
      <SlackVerification
        key={attempt}
        purpose="reset"
        slackId={slackId}
        onSlackIdChange={setSlackId}
        verified={verified}
        onVerified={() => {
          request.clearError();
          setVerified(true);
        }}
        onReset={() => setVerified(false)}
      />
      {verified && (
        <form className="stack" onSubmit={submit} noValidate>
          <TextField
            label="새 비밀번호"
            type="password"
            value={password}
            onChange={setPassword}
            error={errors.password}
            autoComplete="new-password"
            disabled={request.busy}
            autoFocus
          />
          <TextField
            label="새 비밀번호 확인"
            type="password"
            value={passwordConfirm}
            onChange={setPasswordConfirm}
            error={errors.passwordConfirm}
            autoComplete="new-password"
            disabled={request.busy}
          />
          <Button type="submit" variant="primary" busy={request.busy} busyLabel="재설정 중">
            비밀번호 재설정
          </Button>
        </form>
      )}
      <ErrorNotice error={request.error} />
      <Button variant="link" onClick={() => navigate('login')} disabled={request.busy}>
        로그인으로 돌아가기
      </Button>
    </div>
  );
}
