import type { TeamDto } from '@deeri/shared';
import { useId, useState } from 'react';
import type { Result } from '../../../../common/result';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import {
  isTeamAdmin,
  MEMBER_ACTION_COPY,
  memberActionMessage,
  memberActions,
  type MemberActionKind,
} from './member-actions';
import { MemberProfileDialog } from './MemberProfileDialog';

/** 지정 요청. 모두 바뀐 팀을 돌려주고, 메인 프로세스가 내 정보(펫의 완장과 메뉴)도 새로 맞춘다. */
const ACTION_CALLS: Readonly<Record<MemberActionKind, (userId: string) => Promise<Result<TeamDto>>>> = {
  transfer: (userId) => window.deeri.team.transfer({ userId }),
  welfare: (userId) => window.deeri.team.assignWelfareManager({ userId }),
  asset: (userId) => window.deeri.team.assignAssetManager({ userId }),
  parking: (userId) => window.deeri.team.assignParkingManager({ userId }),
  report: (userId) => window.deeri.team.assignWeeklyReportManager({ userId }),
};

interface MemberProfileProps {
  team: TeamDto;
  /** 보는 사람(나) */
  viewerId: string;
  /** 정보를 볼 팀원. null이면 닫혀 있다. */
  memberId: string | null;
  onClose: () => void;
  /** 지정이 끝나 팀이 바뀌었다. */
  onChanged: (team: TeamDto, kind: MemberActionKind) => void;
}

/**
 * 팀원 정보 창. 누구나 팀원의 정보를 볼 수 있고, 팀 관리자에게만 "관리자 지정" 버튼들이 보인다.
 * 지정은 확인 창을 한 번 거치고, 끝난 뒤에도 이 창은 열린 채 바뀐 역할을 보여 준다.
 */
export function MemberProfile({ team, viewerId, memberId, onClose, onChanged }: MemberProfileProps) {
  // 그사이 팀에서 빠진 사람이면 창도 닫힌다.
  const member = team.members.find((candidate) => candidate.id === memberId) ?? null;
  const adminTitleId = useId();
  const [action, setAction] = useState<MemberActionKind | null>(null);
  const request = useRequest();

  const actions = member ? memberActions({ id: viewerId, isAdmin: isTeamAdmin(team, viewerId) }, member) : [];

  const confirm = async (): Promise<void> => {
    if (!member || !action) return;
    const updated = await request.run(() => ACTION_CALLS[action](member.id));
    if (!updated) return;
    setAction(null);
    onChanged(updated, action);
  };

  const closeConfirm = (): void => {
    request.clearError();
    setAction(null);
  };

  return (
    <>
      <MemberProfileDialog member={member} isMe={member?.id === viewerId} onClose={onClose}>
        {member && actions.length > 0 && (
          <section className="member-profile-admin" aria-labelledby={adminTitleId}>
            <h3 className="welfare-small" id={adminTitleId}>
              관리자 지정
            </h3>
            <div className="member-profile-actions">
              {actions.map((kind) => (
                <Button
                  key={kind}
                  size="small"
                  aria-label={MEMBER_ACTION_COPY[kind].describe(member.nickname)}
                  onClick={() => setAction(kind)}
                >
                  {MEMBER_ACTION_COPY[kind].button}
                </Button>
              ))}
            </div>
          </section>
        )}
      </MemberProfileDialog>
      <ConfirmDialog
        open={action !== null && member !== null}
        title={action ? MEMBER_ACTION_COPY[action].title : ''}
        message={action && member ? memberActionMessage(action, member.nickname, team.members) : ''}
        confirmLabel={action ? MEMBER_ACTION_COPY[action].confirmLabel : ''}
        busy={request.busy}
        error={request.error?.message}
        onConfirm={() => void confirm()}
        onCancel={closeConfirm}
      />
    </>
  );
}
