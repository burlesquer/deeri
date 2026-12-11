import type { TeamDto, TeamMemberDto } from '@deeri/shared';
import { useId, useState } from 'react';
import type { Result } from '../../../../common/result';
import { memberLabel } from '../../../../common/team-info';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { useModalDialog } from '../../../shared/ui/useModalDialog';
import { InfoRows } from '../welfare/parts';
import { formatJoinedDate } from './format';
import {
  isTeamAdmin,
  MEMBER_ACTION_COPY,
  memberActionMessage,
  memberActions,
  type MemberActionKind,
} from './member-actions';
import { MemberRoles, MemberSprite } from './MemberRow';

const NO_NAME = '—';

/** 지정 요청. 모두 바뀐 팀을 돌려주고, 메인 프로세스가 내 정보(펫의 완장과 메뉴)도 새로 맞춘다. */
const ACTION_CALLS: Readonly<Record<MemberActionKind, (userId: string) => Promise<Result<TeamDto>>>> = {
  transfer: (userId) => window.deeri.team.transfer({ userId }),
  welfare: (userId) => window.deeri.team.assignWelfareManager({ userId }),
  asset: (userId) => window.deeri.team.assignAssetManager({ userId }),
  parking: (userId) => window.deeri.team.assignParkingManager({ userId }),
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
  const { dialogRef, bodyRef } = useModalDialog(member !== null);
  const titleId = useId();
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
      <dialog
        ref={dialogRef}
        className="dialog"
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          onClose();
        }}
      >
        <div className="dialog-body" ref={bodyRef}>
          <div className="dialog-title dialog-title-row">
            <h2 id={titleId}>팀원 정보</h2>
            <CloseButton onClick={onClose} />
          </div>
          {member && (
            <>
              <ProfileHead member={member} isMe={member.id === viewerId} />
              <InfoRows
                rows={[
                  { label: '닉네임', value: member.nickname },
                  { label: '이름', value: member.name ?? NO_NAME },
                  { label: 'Slack ID', value: member.slackId },
                  { label: '가입', value: formatJoinedDate(member.joinedAt) },
                ]}
              />
              {actions.length > 0 && (
                <section className="member-profile-admin" aria-labelledby={`${titleId}-admin`}>
                  <h3 className="welfare-small" id={`${titleId}-admin`}>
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
            </>
          )}
        </div>
      </dialog>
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

/** 창 맨 위의 사람: 완장을 찬 스프라이트, `닉네임 (이름)`, 그 아래 맡은 역할 */
function ProfileHead({ member, isMe }: { member: TeamMemberDto; isMe: boolean }) {
  return (
    <div className="member-profile-head">
      <MemberSprite member={member} />
      <div className="member-info">
        <p className="member-profile-name">
          <span className="member-profile-nick">{memberLabel(member)}</span>
          {isMe && <span className="member-me">나</span>}
        </p>
        <MemberRoles member={member} />
      </div>
    </div>
  );
}
