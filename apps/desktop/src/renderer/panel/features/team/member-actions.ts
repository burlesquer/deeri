import type { TeamDto, TeamMemberDto } from '@deeri/shared';
import {
  assetAssignConfirmMessage,
  parkingAssignConfirmMessage,
  reportAssignConfirmMessage,
  transferConfirmMessage,
  welfareAssignConfirmMessage,
} from './format';

/**
 * 팀원 정보 창에서 팀 관리자가 할 수 있는 지정. (순수 계산)
 * 팀원을 내보내는 동작은 없다: 팀에서 빠지는 것은 본인이 나갈 때뿐이다.
 */
export const MEMBER_ACTION_KINDS = ['transfer', 'welfare', 'asset', 'parking', 'report'] as const;
export type MemberActionKind = (typeof MEMBER_ACTION_KINDS)[number];

type MemberRoles = Pick<TeamMemberDto, 'id' | 'welfareManager' | 'assetManager' | 'parkingManager' | 'weeklyReportManager'>;

/** 보는 사람이 이 팀의 관리자인지. 양도 직후에도 맞도록 방금 받은 팀 목록에서 판단한다. */
export const isTeamAdmin = (team: Pick<TeamDto, 'members'>, userId: string): boolean =>
  team.members.some((member) => member.id === userId && member.role === 'admin');

/**
 * 이 팀원에게 보여 줄 지정 버튼들(보이는 순서대로). 팀 관리자가 아니면 없다.
 *   관리자 양도: 나 자신에게는 없다 / 복후비·자산·주차·주간보고 지정: 이미 맡은 사람에게는 없다(나 자신은 지정할 수 있다).
 */
export function memberActions(viewer: { id: string; isAdmin: boolean }, member: MemberRoles): MemberActionKind[] {
  if (!viewer.isAdmin) return [];
  const allowed: Readonly<Record<MemberActionKind, boolean>> = {
    transfer: member.id !== viewer.id,
    welfare: !member.welfareManager,
    asset: !member.assetManager,
    parking: !member.parkingManager,
    report: !member.weeklyReportManager,
  };
  return MEMBER_ACTION_KINDS.filter((kind) => allowed[kind]);
}

export interface MemberActionCopy {
  /** 팀원 정보 창의 작은 버튼 */
  button: string;
  /** 확인 창 제목 */
  title: string;
  /** 확인 창의 확인 버튼 */
  confirmLabel: string;
  /** 버튼을 읽어 주는 이름 */
  describe: (nickname: string) => string;
}

export const MEMBER_ACTION_COPY: Readonly<Record<MemberActionKind, MemberActionCopy>> = {
  transfer: {
    button: '관리자 양도',
    title: '관리자 양도',
    confirmLabel: '양도',
    describe: (nickname) => `${nickname}님에게 관리자 양도`,
  },
  welfare: {
    button: '복후비 지정',
    title: '복후비 관리자 지정',
    confirmLabel: '지정',
    describe: (nickname) => `${nickname}님을 복후비 관리자로 지정`,
  },
  asset: {
    button: '자산 지정',
    title: '자산 관리자 지정',
    confirmLabel: '지정',
    describe: (nickname) => `${nickname}님을 자산 관리자로 지정`,
  },
  parking: {
    button: '주차 지정',
    title: '주차 관리자 지정',
    confirmLabel: '지정',
    describe: (nickname) => `${nickname}님을 주차 관리자로 지정`,
  },
  report: {
    button: '주간보고 지정',
    title: '주간보고서 관리자 지정',
    confirmLabel: '지정',
    describe: (nickname) => `${nickname}님을 주간보고서 관리자로 지정`,
  },
};

const holderNickname = (members: readonly TeamMemberDto[], holds: (member: TeamMemberDto) => boolean): string | null =>
  members.find(holds)?.nickname ?? null;

/** 확인 창 문구. 한 사람만 맡는 역할은 지금 맡고 있는 사람이 내려온다는 것도 알린다. */
export function memberActionMessage(kind: MemberActionKind, nickname: string, members: readonly TeamMemberDto[]): string {
  switch (kind) {
    case 'transfer':
      return transferConfirmMessage(nickname);
    case 'welfare':
      return welfareAssignConfirmMessage(nickname, holderNickname(members, (member) => member.welfareManager));
    case 'asset':
      return assetAssignConfirmMessage(nickname, holderNickname(members, (member) => member.assetManager));
    case 'parking':
      return parkingAssignConfirmMessage(nickname, holderNickname(members, (member) => member.parkingManager));
    case 'report':
      return reportAssignConfirmMessage(nickname, holderNickname(members, (member) => member.weeklyReportManager));
  }
}
