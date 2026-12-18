import type { TeamMemberDto } from '@deeri/shared';
import { memberLabel } from '../../../../common/team-info';
import { ARMBAND_KINDS } from '../../../shared/sprite/armbands';
import { CharacterSprite } from '../../../shared/sprite/CharacterSprite';
import { armbandsFor } from '../../../shared/sprite/compose';
import { ArmbandBadge } from '../../../shared/sprite/PixelIcon';
import { formatJoinedDate, memberRoleLabel, PLAIN_MEMBER_LABEL, SHORT_ROLE_LABELS } from './format';

const MEMBER_SPRITE_SCALE = 2;
const BADGE_SCALE = 2;

/** 그리는 데 쓰는 팀원의 값. 계정 번호가 없는 운영 화면의 팀원도 그릴 수 있다. */
export type MemberFace = Omit<TeamMemberDto, 'id'>;

/** 팀원 줄의 둘째 줄: 맡은 역할마다 완장 배지와 짧은 이름을 짝지어 늘어놓는다. 맡은 것이 없으면 "팀원" */
export function MemberRoleLine({ member }: { member: MemberFace }) {
  const armbands = armbandsFor(member);
  const kinds = ARMBAND_KINDS.filter((kind) => armbands[kind]);
  return (
    <span className="member-roles" title={memberRoleLabel(member) ?? undefined}>
      {kinds.length === 0
        ? PLAIN_MEMBER_LABEL
        : kinds.map((kind) => (
            <span key={kind} className="member-role">
              <ArmbandBadge kind={kind} scale={BADGE_SCALE} />
              {SHORT_ROLE_LABELS[kind]}
            </span>
          ))}
    </span>
  );
}

/** 팀원 정보 창의 맡은 역할: 완장 배지들(팀 관리자 → 복후비 → 자산 → 주차 → 주간보고서)과 역할 이름. 맡은 것이 없으면 그리지 않는다. */
export function MemberRoles({ member }: { member: MemberFace }) {
  const roleLabel = memberRoleLabel(member);
  if (!roleLabel) return null;
  const armbands = armbandsFor(member);
  return (
    <span className="member-role">
      {ARMBAND_KINDS.filter((kind) => armbands[kind]).map((kind) => (
        <ArmbandBadge key={kind} kind={kind} scale={BADGE_SCALE} />
      ))}
      {roleLabel}
    </span>
  );
}

export function MemberSprite({ member }: { member: MemberFace }) {
  return <CharacterSprite character={member.character} armbands={armbandsFor(member)} scale={MEMBER_SPRITE_SCALE} blink={false} />;
}

interface MemberRowProps {
  member: TeamMemberDto;
  isMe: boolean;
  /** 줄을 누르면 이 팀원의 정보 창을 연다. */
  onOpen: (member: TeamMemberDto) => void;
}

/** 팀원 한 줄. 줄 전체가 버튼이라 키보드로도 팀원 정보를 열 수 있다. (버튼 안이라 문단 대신 span을 쓴다.) */
export function MemberRow({ member, isMe, onOpen }: MemberRowProps) {
  // 실명이 있으면 `닉네임 (이름)`
  const label = memberLabel(member);
  return (
    <li className="member-item">
      <button type="button" className="member member-open" aria-haspopup="dialog" onClick={() => onOpen(member)}>
        <MemberSprite member={member} />
        <span className="member-info">
          <span className="member-name">
            {/* 줄 높이가 고정이라 긴 이름은 줄여 보여 주고, 전체는 마우스를 올리면 보인다. */}
            <span className="member-nick" title={label}>
              {label}
            </span>
            {isMe && <span className="member-me">나</span>}
            <span className="member-side">
              {member.slackId} · 가입 {formatJoinedDate(member.joinedAt)}
            </span>
          </span>
          {/* 역할이 여럿이라 이름 옆에 두지 않고 다음 줄에 모은다. */}
          <MemberRoleLine member={member} />
        </span>
        <span className="visually-hidden">팀원 정보 보기</span>
      </button>
    </li>
  );
}
