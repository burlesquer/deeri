import type { TeamDto, TeamJoinRequest, UserDto } from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { CodeGuessLimiter } from './codeGuessLimiter.js';
import type { JoinRequestRepository } from './joinRequestRepository.js';
import type { Notifier } from './notifier.js';
import type { Presenter } from './presenter.js';
import type { TeamRecord, TeamRepository } from './repository.js';

export interface JoinRequestService {
  /** 팀이 없는 사용자가 가입을 요청한다. 관리자가 승인해야 팀원이 된다. */
  request(user: UserRecord, target: TeamJoinRequest): UserDto;
  cancel(user: UserRecord): UserDto;
  approve(admin: UserRecord, requesterId: string): TeamDto;
  reject(admin: UserRecord, requesterId: string): TeamDto;
}

interface Deps {
  db: Db;
  users: UserRepository;
  teams: TeamRepository;
  joinRequests: JoinRequestRepository;
  presenter: Presenter;
  notifier: Notifier;
  codeGuesses: CodeGuessLimiter;
  clock: Clock;
}

interface PendingDecision {
  team: TeamRecord;
  requester: UserRecord;
}

export function createJoinRequestService(deps: Deps): JoinRequestService {
  const { db, users, teams, joinRequests, presenter, notifier, codeGuesses, clock } = deps;

  const notifyAdmin = (team: TeamRecord, requester: UserRecord): void => {
    const admin = users.findById(team.adminUserId);
    if (!admin) return;
    notifier.notify(
      admin.slackId,
      `${requester.nickname}님이 ${team.name} 팀 가입을 요청했습니다. Deeri의 팀 › 팀원에서 승인해 주세요.`,
    );
  };

  /** 관리자인지, 그리고 그 사람의 팀 앞으로 온 대기 요청이 맞는지 확인한다. */
  const pendingFor = (admin: UserRecord, requesterId: string): PendingDecision => {
    if (!admin.membership) throw new AppError('NOT_IN_TEAM');
    if (admin.membership.role !== 'admin') {
      throw new AppError('FORBIDDEN', '팀 관리자만 할 수 있습니다.');
    }
    const request = joinRequests.findByUser(requesterId);
    const team = teams.findById(admin.membership.teamId);
    const requester = users.findById(requesterId);
    if (!request || !team || !requester || request.teamId !== team.id) {
      throw new AppError('JOIN_REQUEST_NOT_FOUND');
    }
    return { team, requester };
  };

  /** 검색 결과에서 고른 팀(teamId)이거나, 팀원에게 전해 들은 코드(teamCode)다. 스키마가 둘 중 하나만 허용한다. */
  const findTarget = (userId: string, target: TeamJoinRequest): TeamRecord | null => {
    if (target.teamId !== undefined) return teams.findById(target.teamId);
    if (target.teamCode === undefined) return null;
    // 코드는 맞힐 수 있는 값이므로, 틀린 횟수를 사용자별로 세어 막는다.
    codeGuesses.assertAllowed(userId);
    const team = teams.findByCode(target.teamCode);
    if (!team) codeGuesses.recordFailure(userId);
    return team;
  };

  return {
    request(user, target) {
      if (user.membership) throw new AppError('ALREADY_IN_TEAM');
      const team = findTarget(user.id, target);
      if (!team) throw new AppError('TEAM_NOT_FOUND');
      // 같은 팀에 다시 요청하면 그대로 둔다. (요청 시각도, 관리자 알림도 반복하지 않는다.)
      if (joinRequests.findByUser(user.id)?.teamId !== team.id) {
        joinRequests.replace({ userId: user.id, teamId: team.id, requestedAt: clock() });
        notifyAdmin(team, user);
      }
      return presenter.user(user);
    },

    cancel(user) {
      if (!joinRequests.deleteByUser(user.id)) throw new AppError('JOIN_REQUEST_NOT_FOUND');
      return presenter.user(user);
    },

    approve(admin, requesterId) {
      const { team, requester } = pendingFor(admin, requesterId);
      if (requester.membership) {
        joinRequests.deleteByUser(requester.id);
        throw new AppError('ALREADY_IN_TEAM', '이미 다른 팀에 소속된 사용자입니다.');
      }
      inTransaction(db, () => {
        users.joinTeam(requester.id, team.id, clock());
        joinRequests.deleteByUser(requester.id);
      });
      notifier.notify(requester.slackId, `${team.name} 팀 가입이 승인되었습니다.`);
      return presenter.team(team.id, { isAdmin: true });
    },

    reject(admin, requesterId) {
      const { team, requester } = pendingFor(admin, requesterId);
      joinRequests.deleteByUser(requester.id);
      notifier.notify(requester.slackId, `${team.name} 팀 가입 요청이 반려되었습니다.`);
      return presenter.team(team.id, { isAdmin: true });
    },
  };
}
