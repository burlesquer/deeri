import { teamLabel } from '../../../../common/team-info';
import type { TeamDto } from '@deeri/shared';
import { useState } from 'react';
import { NETWORK_ERROR_MESSAGE } from '../../../../common/result';
import { leaveMessage, leavePlan, leaveRequest, type LeavePlan } from '../../../../common/team-rules';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { SuccessorPicker } from './SuccessorPicker';

const CONFIRM_LABELS: Readonly<Record<LeavePlan['kind'], string>> = {
  member: '나가기',
  successor: '넘기고 나가기',
  dissolve: '팀 삭제하고 나가기',
};

interface LeaveTeamProps {
  team: TeamDto;
  userId: string;
  /** 서버의 팀 상태가 화면과 달라졌을 때(그사이 누가 들어옴) 팀을 다시 불러온다. */
  onStale: () => Promise<void>;
}

/**
 * 팀 나가기 버튼과 확인 창.
 * 성공하면 메인 프로세스가 팀이 없는 내 정보를 방송하고, 화면은 그 방송으로 팀 없는 상태로 돌아간다.
 */
export function LeaveTeam({ team, userId, onStale }: LeaveTeamProps) {
  const [open, setOpen] = useState(false);
  const [successorId, setSuccessorId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 팀이 다시 불러와지면 어떤 확인 창인지도 따라 바뀐다.
  const plan = leavePlan(team, userId);
  const request = leaveRequest(plan, successorId);

  const close = (): void => {
    setOpen(false);
    setSuccessorId(null);
    setError(null);
  };

  const confirm = async (): Promise<void> => {
    if (!request) return;
    setBusy(true);
    setError(null);
    const result = await window.deeri.team.leave(request).catch(() => null);
    setBusy(false);
    if (result?.ok) return;
    setError(result ? result.error.message : NETWORK_ERROR_MESSAGE);
    if (result?.error.code !== 'SUCCESSOR_REQUIRED') return;
    // 그사이 팀원이 생겼다: 팀을 새로 받아 넘겨받을 사람을 고르는 창으로 바꾼다.
    setSuccessorId(null);
    await onStale();
  };

  return (
    <section className="team-leave" aria-label="팀 나가기">
      <Button size="small" onClick={() => setOpen(true)}>
        팀 나가기
      </Button>
      <ConfirmDialog
        open={open}
        title="팀 나가기"
        message={leaveMessage(plan, teamLabel(team))}
        confirmLabel={CONFIRM_LABELS[plan.kind]}
        busy={busy}
        confirmDisabled={request === null}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={close}
      >
        {plan.kind === 'successor' && (
          <SuccessorPicker candidates={plan.candidates} value={successorId} onChange={setSuccessorId} disabled={busy} />
        )}
      </ConfirmDialog>
    </section>
  );
}
