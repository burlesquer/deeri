import { teamCodeSchema } from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { firstError } from '../../../../common/validation';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { TextField } from '../../../shared/ui/TextField';
import { normalizeTeamCode } from './team-choice';

const CODE_FALLBACK = '팀 코드는 6자리입니다.';
const TEAM_CODE_LENGTH = 6;

/**
 * 팀원에게 직접 전해 들은 팀 코드로 가입을 요청한다.
 * 코드를 입력하는 동안에는 어떤 팀인지 알아보지 않는다: 보내기 전에는 팀 이름이 드러나지 않는다.
 */
export function TeamCodeForm() {
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const joining = useRequest();

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const teamCode = normalizeTeamCode(code);
    setCodeError(teamCode ? null : firstError(teamCodeSchema, code, CODE_FALLBACK));
    if (teamCode) void joining.run(() => window.deeri.team.join({ teamCode }));
  };

  return (
    <form className="stack stack-tight" onSubmit={submit} noValidate>
      <TextField
        label="팀 코드 입력"
        value={code}
        onChange={(value) => {
          setCode(value.toUpperCase());
          setCodeError(null);
        }}
        error={codeError}
        maxLength={TEAM_CODE_LENGTH}
        autoComplete="off"
        disabled={joining.busy}
        autoFocus
        addon={
          <Button type="submit" variant="primary" busy={joining.busy} busyLabel="보내는 중">
            가입 요청 보내기
          </Button>
        }
      />
      {/* 없는 코드면 서버의 안내(TEAM_NOT_FOUND)를 그대로 보여 준다. */}
      <ErrorNotice error={joining.error} />
    </form>
  );
}
