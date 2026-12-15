import { LIMITS, type TeamDto, type UserDto } from '@deeri/shared';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  DELETE_CONFIRM_WORD,
  deleteNotice,
  deletePlan,
  deleteRequest,
} from '../../../../common/account-rules';
import { NETWORK_ERROR_MESSAGE, type ClientError } from '../../../../common/result';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { TextField } from '../../../shared/ui/TextField';
import { SuccessorPicker } from '../team/SuccessorPicker';

const NETWORK_FAILURE: ClientError = { code: 'NETWORK', message: NETWORK_ERROR_MESSAGE };
/** 확인 창이 창 높이를 넘지 않게, 넘겨받을 팀원은 한 쪽에 4명씩 보여 준다. */
const SUCCESSORS_PER_PAGE = 4;

interface DeleteAccountProps {
  user: UserDto;
  /** 「회원 탈퇴」와 같은 줄의 오른쪽 끝에 놓을 것(로그아웃). 줄을 늘리지 않아 화면 높이가 그대로다. */
  beside?: ReactNode;
}

/**
 * 회원 탈퇴. 계정 구역 맨 아래에 놓인다. 이 구역에는 관리자에게만 필요한 안내와 버튼 한 줄만 있고,
 * 실제로 탈퇴하는 데 필요한 것(넘겨받을 팀원, 현재 비밀번호, 확인 낱말)은 모두 확인 창 안에서 받는다.
 * 성공하면 메인 프로세스가 로그아웃과 똑같이 세션을 지우고 패널을 닫는다.
 */
export function DeleteAccount({ user, beside }: DeleteAccountProps) {
  const [team, setTeam] = useState<TeamDto | null>(null);
  /** 서버에서 내 최신 상태(팀 소속)를 확인했는지. 확인 전에는 탈퇴를 시작할 수 없다. */
  const [checked, setChecked] = useState(false);
  const [loadError, setLoadError] = useState<ClientError | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmWord, setConfirmWord] = useState('');
  const [successorId, setSuccessorId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const teamId = user.team?.id ?? null;

  /** 팀이 있으면 팀원 목록을 받아 어떤 경우인지 정한다. */
  const loadTeam = useCallback(async (): Promise<void> => {
    const result = await window.deeri.team.mine().catch(() => null);
    if (result?.ok) setTeam(result.data);
    setLoadError(result?.ok ? null : (result?.error ?? NETWORK_FAILURE));
  }, []);

  /** 되돌릴 수 없는 일이므로, 화면이 알고 있던 팀 소속을 믿지 않고 /me를 다시 받는다. */
  const refreshMe = useCallback(async (): Promise<void> => {
    const result = await window.deeri.me.refresh().catch(() => null);
    if (!result?.ok) setLoadError(result?.error ?? NETWORK_FAILURE);
  }, []);

  useEffect(() => {
    let active = true;
    void refreshMe().then(() => {
      if (active) setChecked(true);
    });
    return () => {
      active = false;
    };
  }, [refreshMe]);

  useEffect(() => {
    if (teamId) void loadTeam();
  }, [teamId, loadTeam]);

  // 패널을 닫았다 다시 열었을 때도 그사이 바뀐 소속과 팀원을 반영한다.
  usePanelShown(() => {
    void refreshMe();
    if (teamId) void loadTeam();
  });

  const plan = deletePlan(user, team);
  const notice = deleteNotice(plan, user);
  const request = deleteRequest(plan, { currentPassword: password, confirmWord, successorId });

  const close = (): void => {
    setOpen(false);
    setPassword('');
    setConfirmWord('');
    setSuccessorId(null);
    setError(null);
  };

  const confirm = async (): Promise<void> => {
    if (!request) return;
    setBusy(true);
    setError(null);
    // 보낸 비밀번호는 결과와 상관없이 바로 화면 상태에서 지운다.
    setPassword('');
    const result = await window.deeri.me.deleteAccount(request).catch(() => null);
    // 성공하면 패널이 닫히고 로그아웃된 화면으로 바뀐다.
    if (result?.ok) return;
    setBusy(false);
    setError(result ? result.error.message : NETWORK_ERROR_MESSAGE);
    if (result?.error.code !== 'SUCCESSOR_REQUIRED') return;
    // 그사이 팀원이 생겼다: 내 정보와 팀을 새로 받아 넘겨받을 사람을 고르게 한다.
    setSuccessorId(null);
    await refreshMe();
    await loadTeam();
  };

  return (
    <section className="stack delete-section" aria-label={beside ? '로그아웃과 회원 탈퇴' : '회원 탈퇴'}>
      {notice && <p className="delete-notice">{notice}</p>}
      <ErrorNotice error={loadError} />
      {plan.kind === 'unknown' && checked && (
        <Button size="small" className="delete-retry" onClick={() => void loadTeam()}>
          팀 정보 다시 불러오기
        </Button>
      )}
      <div className="account-exit">
        <Button onClick={() => setOpen(true)} disabled={!checked || plan.kind === 'unknown'}>
          회원 탈퇴
        </Button>
        {beside}
      </div>
      <ConfirmDialog
        open={open}
        title="회원 탈퇴"
        message={notice ?? undefined}
        confirmLabel="탈퇴"
        busy={busy}
        confirmDisabled={request === null}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={close}
      >
        {plan.kind === 'successor' && (
          <SuccessorPicker
            candidates={plan.candidates}
            value={successorId}
            onChange={setSuccessorId}
            disabled={busy}
            pageSize={SUCCESSORS_PER_PAGE}
          />
        )}
        <TextField
          label="현재 비밀번호"
          type="password"
          value={password}
          onChange={setPassword}
          maxLength={LIMITS.passwordMax}
          autoComplete="current-password"
          disabled={busy}
        />
        <TextField
          label={`확인을 위해 "${DELETE_CONFIRM_WORD}"를 입력해 주세요`}
          value={confirmWord}
          onChange={setConfirmWord}
          maxLength={DELETE_CONFIRM_WORD.length + 2}
          autoComplete="off"
          disabled={busy}
        />
      </ConfirmDialog>
    </section>
  );
}
