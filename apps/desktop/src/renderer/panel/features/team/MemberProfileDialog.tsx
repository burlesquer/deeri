import { useId, type ReactNode } from 'react';
import { memberLabel } from '../../../../common/team-info';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { useModalDialog } from '../../../shared/ui/useModalDialog';
import { InfoRows, type InfoRow } from '../welfare/parts';
import { formatJoinedDate } from './format';
import { MemberRoles, MemberSprite, type MemberFace } from './MemberRow';

const NO_NAME = '—';

interface MemberProfileDialogProps {
  /** 정보를 볼 팀원. null이면 닫혀 있다. */
  member: MemberFace | null;
  /** 보는 사람 자신이다: 이름 옆에 「나」가 붙는다 */
  isMe?: boolean;
  /** 가입 아래에 덧붙이는 줄 (운영 화면의 앱 버전과 운영체제) */
  extraRows?: readonly InfoRow[];
  onClose: () => void;
  /** 정보 아래에 덧붙이는 것 (팀 화면의 관리자 지정) */
  children?: ReactNode;
}

/** 팀원 정보 창(읽기 전용): 완장을 찬 스프라이트와 이름, 맡은 역할, 그리고 닉네임·이름·Slack ID·가입. 팀 화면과 운영 화면이 함께 쓴다. */
export function MemberProfileDialog({ member, isMe = false, extraRows = [], onClose, children }: MemberProfileDialogProps) {
  const { dialogRef, bodyRef } = useModalDialog(member !== null);
  const titleId = useId();

  return (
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
            <ProfileHead member={member} isMe={isMe} />
            <InfoRows
              rows={[
                { label: '닉네임', value: member.nickname },
                { label: '이름', value: member.name ?? NO_NAME },
                { label: 'Slack ID', value: member.slackId },
                { label: '가입', value: formatJoinedDate(member.joinedAt) },
                ...extraRows,
              ]}
            />
            {children}
          </>
        )}
      </div>
    </dialog>
  );
}

/** 창 맨 위의 사람: 완장을 찬 스프라이트, `닉네임 (이름)`, 그 아래 맡은 역할 */
function ProfileHead({ member, isMe }: { member: MemberFace; isMe: boolean }) {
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
