import type { TeamDto, TeamMemberDto, UserDto } from '@deeri/shared';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { JoinRequestRepository } from './joinRequestRepository.js';
import type { TeamRepository } from './repository.js';

/** 내부 레코드를 클라이언트용 DTO로 바꾼다. (비밀번호 해시 등 내부 필드는 빠진다.) */
export interface Presenter {
  user(user: UserRecord): UserDto;
  /** DB에서 최신 상태를 다시 읽어 만든다. 상태를 바꾼 직후에 쓴다. */
  userById(userId: string): UserDto;
  /** joinRequests는 관리자가 볼 때만 채운다. */
  team(teamId: string, viewer: { isAdmin: boolean }): TeamDto;
}

interface Deps {
  users: UserRepository;
  teams: TeamRepository;
  joinRequests: JoinRequestRepository;
}

function toMember(user: UserRecord): TeamMemberDto[] {
  if (!user.membership) return [];
  return [
    {
      id: user.id,
      nickname: user.nickname,
      name: user.name,
      slackId: user.slackId,
      role: user.membership.role,
      welfareManager: user.membership.welfareManager,
      assetManager: user.membership.assetManager,
      parkingManager: user.membership.parkingManager,
      character: user.character,
      joinedAt: new Date(user.membership.joinedAt).toISOString(),
    },
  ];
}

export function createPresenter({ users, teams, joinRequests }: Deps): Presenter {
  const teamOf = (user: UserRecord): UserDto['team'] => {
    if (!user.membership) return null;
    const team = teams.findById(user.membership.teamId);
    if (!team) return null;
    return {
      id: team.id,
      department: team.department,
      name: team.name,
      code: team.code,
      role: user.membership.role,
      welfareManager: user.membership.welfareManager,
      assetManager: user.membership.assetManager,
      parkingManager: user.membership.parkingManager,
    };
  };

  const pendingJoinOf = (user: UserRecord): UserDto['pendingJoin'] => {
    if (user.membership) return null;
    const request = joinRequests.findByUser(user.id);
    const team = request ? teams.findById(request.teamId) : null;
    if (!request || !team) return null;
    return {
      // 아직 멤버가 아니므로 팀 코드는 넣지 않는다.
      teamId: team.id,
      teamDepartment: team.department,
      teamName: team.name,
      requestedAt: new Date(request.requestedAt).toISOString(),
    };
  };

  const present = (user: UserRecord): UserDto => ({
    id: user.id,
    loginId: user.loginId,
    nickname: user.nickname,
    name: user.name,
    slackId: user.slackId,
    character: user.character,
    team: teamOf(user),
    pendingJoin: pendingJoinOf(user),
  });

  return {
    user: present,

    userById(userId) {
      const user = users.findById(userId);
      if (!user) throw new Error(`User ${userId} disappeared`);
      return present(user);
    },

    team(teamId, viewer) {
      const team = teams.findById(teamId);
      if (!team) throw new AppError('NOT_IN_TEAM');
      return {
        id: team.id,
        department: team.department,
        name: team.name,
        code: team.code,
        members: users.listByTeam(team.id).flatMap(toMember),
        joinRequests: viewer.isAdmin ? joinRequests.listByTeam(team.id) : [],
      };
    },
  };
}
