import type { ParkingAccountPush, ParkingOverviewDto, ParkingStatusDto } from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { TeamRepository } from '../teams/repository.js';
import { managerOf, memberOf, toIso } from './access.js';
import type { ParkingAccountRepository } from './accountRepository.js';
import type { ParkingRequestRepository } from './requestRepository.js';

export interface ParkingAccountService {
  /** 메뉴의 느낌표와 안내에 쓰는 요약 */
  overview(user: UserRecord): ParkingOverviewDto;
  status(user: UserRecord): ParkingStatusDto;
  /** 주차 관리자의 앱이 인증됐다고 알리며 현황을 올린다. 읽은 때는 서버 시각으로 적는다. */
  push(user: UserRecord, snapshot: ParkingAccountPush): ParkingStatusDto;
  /** 로그인이 풀렸다. 현황은 남는다. 인증한 적이 없으면(none) 그대로 none이다. */
  expire(user: UserRecord): ParkingStatusDto;
  /** 인증 해제: 상태와 현황을 지운다. */
  release(user: UserRecord): ParkingStatusDto;
}

interface Deps {
  users: UserRepository;
  teams: TeamRepository;
  accounts: ParkingAccountRepository;
  requests: ParkingRequestRepository;
  clock: Clock;
}

export function createParkingAccountService(deps: Deps): ParkingAccountService {
  const { users, teams, accounts, requests, clock } = deps;

  const managerNicknameOf = (teamId: string): string => {
    const team = teams.findById(teamId);
    if (!team) throw new AppError('NOT_IN_TEAM');
    return users.findById(team.parkingManagerUserId)?.nickname ?? '';
  };

  const statusOf = (teamId: string): ParkingStatusDto => {
    const account = accounts.find(teamId);
    const managerNickname = managerNicknameOf(teamId);
    if (!account) {
      return { account: 'none', managerNickname, store: '', parkingLot: '', coupons: [], fetchedAt: null };
    }
    return {
      account: account.state,
      managerNickname,
      store: account.store,
      parkingLot: account.parkingLot,
      coupons: account.coupons,
      fetchedAt: toIso(account.fetchedAt),
    };
  };

  return {
    overview(user) {
      const { teamId, parkingManager } = memberOf(user);
      return {
        isManager: parkingManager,
        managerNickname: managerNicknameOf(teamId),
        account: accounts.find(teamId)?.state ?? 'none',
        pendingCount: parkingManager ? requests.countByTeam(teamId, 'pending') : 0,
        unseenCount: requests.countUnseen(user.id),
      };
    },

    status: (user) => statusOf(memberOf(user).teamId),

    push(user, snapshot) {
      const { teamId } = managerOf(user);
      accounts.saveVerified(teamId, snapshot, clock());
      return statusOf(teamId);
    },

    expire(user) {
      const { teamId } = managerOf(user);
      accounts.markExpired(teamId);
      return statusOf(teamId);
    },

    release(user) {
      const { teamId } = managerOf(user);
      accounts.remove(teamId);
      return statusOf(teamId);
    },
  };
}
