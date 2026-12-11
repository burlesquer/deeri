import { useState } from 'react';
import type { UserDto } from '@deeri/shared';
import { teamLabel } from '../../../../common/team-info';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { TeamInfoForm } from './TeamInfoForm';
import { formatJoinedDate, pendingJoinTitle } from './format';
import './team.css';

interface TeamPendingProps {
  pending: NonNullable<UserDto['pendingJoin']>;
}

/**
 * 가입 요청을 보내고 관리자의 승인을 기다리는 화면.
 * 새로 고침·취소·팀 만들기 모두 메인 프로세스가 내 정보를 방송하므로, 승인되면 이 화면은 팀원 목록으로 바뀐다.
 */
export function TeamPending({ pending }: TeamPendingProps) {
  const refreshing = useRequest();
  const cancelling = useRequest();
  const creating = useRequest();
  const busy = refreshing.busy || cancelling.busy || creating.busy;
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="stack">
      <section className="team-head team-pending" aria-labelledby="team-pending-title">
        <h2 className="team-pending-title" id="team-pending-title">
          {pendingJoinTitle(teamLabel({ department: pending.teamDepartment, name: pending.teamName }))}
        </h2>
        <p className="team-pending-meta">
          <span>요청 {formatJoinedDate(pending.requestedAt)}</span>
        </p>
        <p className="team-code-note">팀 관리자가 승인하면 팀원이 됩니다.</p>
        <div className="team-pending-actions">
          <Button
            busy={refreshing.busy}
            busyLabel="확인하는 중"
            disabled={busy}
            onClick={() => void refreshing.run(() => window.deeri.me.refresh())}
          >
            새로 고침
          </Button>
          <Button
            busy={cancelling.busy}
            busyLabel="취소하는 중"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            요청 취소
          </Button>
        </div>
        <ErrorNotice error={refreshing.error ?? cancelling.error} />
        <ConfirmDialog
          open={confirming}
          title="가입 요청 취소"
          message="보낸 가입 요청을 취소할까요? 다시 들어가려면 요청을 새로 보내야 합니다."
          confirmLabel="요청 취소"
          cancelLabel="그대로 두기"
          busy={cancelling.busy}
          onConfirm={() => void cancelling.run(() => window.deeri.team.cancelJoin()).then(() => setConfirming(false))}
          onCancel={() => setConfirming(false)}
        />
      </section>
      <section className="stack team-block" aria-labelledby="team-pending-create">
        <h3 className="team-section-title" id="team-pending-create">
          새 팀 만들기
        </h3>
        <p className="team-code-note">새 팀을 만들면 보낸 가입 요청은 취소됩니다.</p>
        <TeamInfoForm
          submitLabel="팀 만들기"
          busyLabel="만드는 중"
          onSubmit={(values) => void creating.run(() => window.deeri.team.create(values))}
          busy={creating.busy}
          error={creating.error}
        />
      </section>
    </div>
  );
}
