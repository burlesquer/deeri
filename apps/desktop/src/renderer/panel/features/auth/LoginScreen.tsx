import { loginSchema } from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { fieldErrors } from '../../../../common/validation';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { TextField } from '../../../shared/ui/TextField';
import type { ScreenProps } from '../../router';

const FALLBACKS = { password: '비밀번호를 입력해 주세요.' };

export function LoginScreen({ navigate, notice }: ScreenProps) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const input = { loginId: loginId.trim(), password };
    const invalid = fieldErrors(loginSchema, input, FALLBACKS);
    setErrors(invalid);
    if (Object.keys(invalid).length > 0) return;
    const user = await request.run(() => window.deeri.auth.login(input));
    if (user) window.deeri.panel.close();
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {notice && <Notice>{notice}</Notice>}
      <TextField
        label="아이디"
        value={loginId}
        onChange={setLoginId}
        error={errors['loginId']}
        autoComplete="username"
        disabled={request.busy}
        autoFocus
      />
      <TextField
        label="비밀번호"
        type="password"
        value={password}
        onChange={setPassword}
        error={errors['password']}
        autoComplete="current-password"
        disabled={request.busy}
      />
      <ErrorNotice error={request.error} />
      <Button type="submit" variant="primary" busy={request.busy} busyLabel="로그인 중">
        로그인
      </Button>
      <div className="row row-between">
        <Button variant="link" onClick={() => navigate('signup')} disabled={request.busy}>
          회원가입
        </Button>
        <Button variant="link" onClick={() => navigate('reset')} disabled={request.busy}>
          비밀번호 찾기
        </Button>
      </div>
    </form>
  );
}
