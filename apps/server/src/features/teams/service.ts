import { randomUUID } from 'node:crypto';
import {
  LIMITS,
  TEAM_CODE_ALPHABET,
  type TeamCreateRequest,
  type TeamDto,
  type TeamLeaveRequest,
  TEAM_SEARCH_PAGE_SIZE,
  type TeamSearchResult,
  type TeamUpdateRequest,
  type UserDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { randomFromAlphabet } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { TeamMembership, UserRecord, UserRepository } from '../auth/userRepository.js';
import type { JoinRequestRepository } from './joinRequestRepository.js';
import type { Presenter } from './presenter.js';
import type { TeamRepository } from './repository.js';

/** 트랜잭션이 커밋된 뒤에 할 일 */
export type PostCommit = () => void;

const CODE_GENERATION_ATTEMPTS = 10;

export interface TeamService {
  /** 부서명이나 팀명으로 찾는다. 범위를 벗어난 쪽 번호는 마지막 쪽으로 맞춘다. */
  search(query: { q: string; page: number }): TeamSearchResult;
  getMine(user: UserRecord): TeamDto;
  /** 팀이 없는 사용자가 새 팀을 만들고 관리자가 된다. 팀은 이 경로로만 생긴다. */
  create(user: UserRecord, input: TeamCreateRequest): TeamDto;
  /** 팀 관리자가 부서명·팀명을 고친다. 같은 이름의 팀이 있어도 된다(팀을 가리는 것은 팀 코드다). */
  update(user: UserRecord, input: TeamUpdateRequest): TeamDto;
  /** 복후비·자산·주차·주간보고서 관리자는 바뀌지 않는다. */
  transferAdmin(user: UserRecord, targetUserId: string): TeamDto;
  /** 팀 관리자가 복후비 관리자를 지정한다. 같은 팀의 팀원이면 누구나(관리자 자신도) 될 수 있다. */
  assignWelfareManager(user: UserRecord, targetUserId: string): TeamDto;
  /** 팀 관리자가 자산 관리자를 지정한다. 규칙은 복후비 관리자 지정과 같다. */
  assignAssetManager(user: UserRecord, targetUserId: string): TeamDto;
  /** 팀 관리자가 주차 관리자를 지정한다. 규칙은 복후비 관리자 지정과 같다. */
  assignParkingManager(user: UserRecord, targetUserId: string): TeamDto;
  /** 팀 관리자가 주간보고서 관리자를 지정한다. 규칙은 복후비 관리자 지정과 같다. */
  assignWeeklyReportManager(user: UserRecord, targetUserId: string): TeamDto;
  /** 팀원은 그냥 나가고, 관리자는 후임에게 넘기고 나가며, 혼자 남은 관리자가 나가면 팀이 없어진다. */
  leave(user: UserRecord, input: TeamLeaveRequest): UserDto;
  /**
   * leave의 본체: 사용자를 팀에서 떼어 낸다. 트랜잭션을 열지 않으므로 호출하는 쪽 트랜잭션 안에서 부른다.
   * (회원 탈퇴가 같은 규칙을 쓴다.) 팀이 없으면 NOT_IN_TEAM.
   * 돌려주는 함수는 트랜잭션이 커밋된 뒤에 불러야 한다(캡처 파일 삭제처럼 되돌릴 수 없는 일).
   */
  detach(user: UserRecord, input: TeamLeaveRequest): PostCommit;
}

/** 팀이 없어지거나 사람이 팀을 떠날 때 팀에 딸린 기능(복리후생비, 팀 자산, 팀 게시판·일정, 주차, 주간보고서) 쪽에서 할 일 */
export interface TeamFeatureHooks {
  /** 트랜잭션 안에서 부른다: 그 사람이 그 팀에 남긴 자료를 지운다. 지난 취합의 서명처럼 팀에 남길 것은 기능마다 정한다. */
  removeUser(userId: string, teamId: string): PostCommit;
  /** 트랜잭션 안에서 부른다: 팀의 자료를 모두 지운다. 되돌릴 수 없는 일(파일 삭제)은 커밋 뒤에 한다. */
  removeTeam(teamId: string): PostCommit;
}
export type TeamWelfareHooks = TeamFeatureHooks;
export interface TeamAssetHooks extends TeamFeatureHooks {
  /**
   * 트랜잭션 안에서 부른다: 자산 관리자가 다른 사람으로 바뀌었다. 공용 자산이 이전 자산 관리자의 목록에서 빠져
   * 새 자산 관리자의 목록으로 옮겨 가므로, 두 사람이 진행 중인 취합에서 해 둔 확인은 풀린다.
   */
  managerChanged(teamId: string, change: { from: string; to: string }): void;
}
export interface TeamParkingHooks extends TeamFeatureHooks {
  /**
   * 트랜잭션 안에서 부른다: 주차 관리자가 다른 사람으로 바뀌었다. 아이파킹 로그인은 이전 관리자의 PC에만 있으므로
   * 계정 상태와 현황을 지운다(새 관리자가 다시 인증한다). 대기 중인 신청은 남는다.
   */
  managerChanged(teamId: string): void;
}

interface Deps {
  db: Db;
  teams: TeamRepository;
  users: UserRepository;
  joinRequests: JoinRequestRepository;
  presenter: Presenter;
  welfare: TeamWelfareHooks;
  assets: TeamAssetHooks;
  /** 팀 게시판·일정 */
  teamSpace: TeamFeatureHooks;
  parking: TeamParkingHooks;
  weeklyReport: TeamFeatureHooks;
  clock: Clock;
}

export function createTeamService(deps: Deps): TeamService {
  const { db, teams, users, joinRequests, presenter, clock } = deps;
  const features: readonly TeamFeatureHooks[] = [
    deps.welfare,
    deps.assets,
    deps.teamSpace,
    deps.parking,
    deps.weeklyReport,
  ];
  const afterAll = (steps: readonly PostCommit[]): PostCommit => () => steps.forEach((step) => step());

  const generateUniqueCode = (): string => {
    for (let attempt = 0; attempt < CODE_GENERATION_ATTEMPTS; attempt += 1) {
      const code = randomFromAlphabet(TEAM_CODE_ALPHABET, LIMITS.teamCodeLength);
      if (!teams.findByCode(code)) return code;
    }
    throw new Error('Could not generate a unique team code');
  };

  const membershipOf = (user: UserRecord): TeamMembership => {
    if (!user.membership) throw new AppError('NOT_IN_TEAM');
    return user.membership;
  };

  /** 같은 팀의 다른 멤버인지 확인하고 그 사람의 id를 돌려준다. */
  const otherMemberOf = (teamId: string, self: UserRecord, targetUserId: string): string => {
    if (targetUserId === self.id) {
      throw new AppError('VALIDATION', '자기 자신에게는 관리자를 넘길 수 없습니다.');
    }
    const target = users.findById(targetUserId);
    if (!target || target.membership?.teamId !== teamId) {
      throw new AppError('NOT_FOUND', '같은 팀의 멤버가 아닙니다.');
    }
    return target.id;
  };

  const deleteTeam = (teamId: string, lastMemberId: string): PostCommit => {
    const afterCommit = afterAll(features.map((feature) => feature.removeTeam(teamId)));
    joinRequests.deleteByTeam(teamId);
    users.leaveTeam(lastMemberId);
    teams.delete(teamId);
    return afterCommit;
  };

  /** 자산 관리자를 바꾼다. 이미 맡고 있는 사람에게 다시 지정하는 것은 아무것도 바꾸지 않는다. 트랜잭션 안에서 부른다. */
  const moveAssetManager = (teamId: string, newManagerId: string): void => {
    const from = teams.findById(teamId)?.assetManagerUserId;
    if (from === undefined || from === newManagerId) return;
    teams.setAssetManager(teamId, newManagerId);
    deps.assets.managerChanged(teamId, { from, to: newManagerId });
  };

  /** 주차 관리자를 바꾼다. 이미 맡고 있는 사람에게 다시 지정하는 것은 아무것도 바꾸지 않는다. 트랜잭션 안에서 부른다. */
  const moveParkingManager = (teamId: string, newManagerId: string): void => {
    const from = teams.findById(teamId)?.parkingManagerUserId;
    if (from === undefined || from === newManagerId) return;
    teams.setParkingManager(teamId, newManagerId);
    deps.parking.managerChanged(teamId);
  };

  /** 떠나는 사람이 맡고 있던 역할(복후비·자산·주차·주간보고서 관리자)을 heirId에게 넘긴다. 트랜잭션 안에서 부른다. */
  const handOverRoles = ({ teamId, ...roles }: TeamMembership, heirId: string): void => {
    if (roles.welfareManager) teams.setWelfareManager(teamId, heirId);
    if (roles.assetManager) moveAssetManager(teamId, heirId);
    if (roles.parkingManager) moveParkingManager(teamId, heirId);
    if (roles.weeklyReportManager) teams.setWeeklyReportManager(teamId, heirId);
  };

  /** 떠나는 관리자가 맡고 있던 다른 역할도 후임(새 팀 관리자)에게 간다. */
  const leaveAsAdmin = (
    user: UserRecord,
    membership: TeamMembership,
    successorId?: string,
  ): PostCommit => {
    const { teamId } = membership;
    const isAlone = users.listByTeam(teamId).length === 1;
    if (isAlone) return deleteTeam(teamId, user.id);
    if (successorId === undefined) throw new AppError('SUCCESSOR_REQUIRED');
    const successor = otherMemberOf(teamId, user, successorId);
    teams.setAdmin(teamId, successor);
    handOverRoles(membership, successor);
    return leaveTeam(user, teamId);
  };

  const leaveTeam = (user: UserRecord, teamId: string): PostCommit => {
    const afterCommit = afterAll(features.map((feature) => feature.removeUser(user.id, teamId)));
    users.leaveTeam(user.id);
    return afterCommit;
  };

  const leaveAsMember = (user: UserRecord, membership: TeamMembership): PostCommit => {
    const team = teams.findById(membership.teamId);
    if (team) handOverRoles(membership, team.adminUserId);
    return leaveTeam(user, membership.teamId);
  };

  const detach = (user: UserRecord, input: TeamLeaveRequest): PostCommit => {
    const membership = membershipOf(user);
    return membership.role === 'admin'
      ? leaveAsAdmin(user, membership, input.successorId)
      : leaveAsMember(user, membership);
  };

  const requireAdmin = (user: UserRecord): TeamMembership => {
    const membership = membershipOf(user);
    if (membership.role !== 'admin') throw new AppError('FORBIDDEN', '팀 관리자만 할 수 있습니다.');
    return membership;
  };

  /** 역할을 맡길 사람: 같은 팀의 팀원이면 누구나(관리자 자신도) 된다. */
  const memberOf = (teamId: string, targetUserId: string): string => {
    const target = users.findById(targetUserId);
    if (!target || target.membership?.teamId !== teamId) {
      throw new AppError('NOT_FOUND', '같은 팀의 멤버가 아닙니다.');
    }
    return target.id;
  };

  return {
    search({ q, page: requestedPage }) {
      const pageSize = TEAM_SEARCH_PAGE_SIZE;
      const total = teams.countMatching(q);
      const pageCount = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requestedPage, pageCount);
      const items = teams.searchMatching(q, { limit: pageSize, offset: (page - 1) * pageSize });
      return { items, total, page, pageSize, pageCount };
    },

    getMine(user) {
      const { teamId, role } = membershipOf(user);
      return presenter.team(teamId, { isAdmin: role === 'admin' });
    },

    create(user, input) {
      if (user.membership) throw new AppError('ALREADY_IN_TEAM');
      const teamId = randomUUID();
      inTransaction(db, () => {
        const now = clock();
        joinRequests.deleteByUser(user.id);
        teams.insert({
          id: teamId,
          department: input.department,
          name: input.name,
          code: generateUniqueCode(),
          adminUserId: user.id,
          welfareManagerUserId: user.id,
          assetManagerUserId: user.id,
          parkingManagerUserId: user.id,
          weeklyReportManagerUserId: user.id,
          createdAt: now,
        });
        users.joinTeam(user.id, teamId, now);
      });
      return presenter.team(teamId, { isAdmin: true });
    },

    update(user, input) {
      const { teamId } = requireAdmin(user);
      teams.rename(teamId, { department: input.department, name: input.name });
      return presenter.team(teamId, { isAdmin: true });
    },

    transferAdmin(user, targetUserId) {
      const { teamId } = requireAdmin(user);
      // 관리자는 teams.admin_user_id 한 칸이라, 한 번의 UPDATE로 원자적으로 바뀐다.
      teams.setAdmin(teamId, otherMemberOf(teamId, user, targetUserId));
      return presenter.team(teamId, { isAdmin: false });
    },

    assignWelfareManager(user, targetUserId) {
      const { teamId } = requireAdmin(user);
      teams.setWelfareManager(teamId, memberOf(teamId, targetUserId));
      return presenter.team(teamId, { isAdmin: true });
    },

    assignAssetManager(user, targetUserId) {
      const { teamId } = requireAdmin(user);
      const newManagerId = memberOf(teamId, targetUserId);
      inTransaction(db, () => moveAssetManager(teamId, newManagerId));
      return presenter.team(teamId, { isAdmin: true });
    },

    assignParkingManager(user, targetUserId) {
      const { teamId } = requireAdmin(user);
      const newManagerId = memberOf(teamId, targetUserId);
      inTransaction(db, () => moveParkingManager(teamId, newManagerId));
      return presenter.team(teamId, { isAdmin: true });
    },

    assignWeeklyReportManager(user, targetUserId) {
      const { teamId } = requireAdmin(user);
      teams.setWeeklyReportManager(teamId, memberOf(teamId, targetUserId));
      return presenter.team(teamId, { isAdmin: true });
    },

    leave(user, input) {
      membershipOf(user);
      const afterCommit = inTransaction(db, () => detach(user, input));
      afterCommit();
      return presenter.userById(user.id);
    },

    detach,
  };
}
