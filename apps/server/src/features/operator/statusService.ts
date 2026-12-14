import {
  CLIENT_OS,
  compareVersions,
  OPERATOR_LIMITS,
  type OperatorClientDto,
  type OperatorStatusDto,
  type OperatorTeamMemberPageDto,
  type OperatorTeamPageDto,
} from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import { pageWindow } from '../../lib/paging.js';
import type { UserRepository } from '../auth/userRepository.js';
import { toTeamMember } from '../teams/presenter.js';
import type { ClientRecord, OperatorStatusRepository } from './statusRepository.js';

export interface OperatorStatusService {
  status(): OperatorStatusDto;
  teams(requestedPage: number): OperatorTeamPageDto;
  teamMembers(teamId: string, requestedPage: number): OperatorTeamMemberPageDto;
}

const TEAM_NOT_FOUND = '팀을 찾을 수 없습니다.';
const STALE_MS = OPERATOR_LIMITS.clientStaleDays * 24 * 60 * 60 * 1000;

/** 요즘 알린 기기들로 본 앱 버전: 가장 높은 버전과, 사람마다의 기기(windows, macos, other 순서). */
interface ClientView {
  latest: string | null;
  byUser: ReadonlyMap<string, OperatorClientDto[]>;
}

export function clientView(records: readonly ClientRecord[]): ClientView {
  const latest = records.reduce<string | null>(
    (highest, { version }) => (highest === null || compareVersions(version, highest) > 0 ? version : highest),
    null,
  );
  const byUser = new Map<string, OperatorClientDto[]>();
  for (const os of CLIENT_OS) {
    for (const record of records.filter((item) => item.os === os)) {
      const outdated = latest !== null && compareVersions(record.version, latest) < 0;
      byUser.set(record.userId, [...(byUser.get(record.userId) ?? []), { os, version: record.version, outdated }]);
    }
  }
  return { latest, byUser };
}

export function createOperatorStatusService(
  repo: OperatorStatusRepository,
  users: Pick<UserRepository, 'findById'>,
  clock: Clock,
): OperatorStatusService {
  // 오래 알리지 않은 기기는 없는 것으로 친다.
  const clients = (): ClientView => clientView(repo.freshClients(clock() - STALE_MS));

  return {
    status() {
      const { latest, byUser } = clients();
      return {
        teamCount: repo.teamCount(),
        userCount: repo.userCount(),
        latestVersion: latest,
        // 기기가 여럿이면 모두 최신이어야 센다.
        latestVersionUsers: [...byUser.values()].filter((own) => own.every((client) => !client.outdated)).length,
      };
    },

    teams(requestedPage) {
      const total = repo.teamCount();
      const window = pageWindow(total, requestedPage, OPERATOR_LIMITS.teamsPageSize);
      const { page, pageSize, pageCount } = window;
      return { items: repo.teamsPage(window), total, page, pageSize, pageCount };
    },

    teamMembers(teamId, requestedPage) {
      const team = repo.team(teamId);
      if (!team) throw new AppError('NOT_FOUND', TEAM_NOT_FOUND);
      const { byUser } = clients();
      const window = pageWindow(team.memberCount, requestedPage, OPERATOR_LIMITS.teamMembersPageSize);
      const { page, pageSize, pageCount } = window;
      // 팀 화면과 같은 팀원 모양에서 계정 번호만 빼고, 요즘 알린 기기들을 붙인다.
      const items = repo.teamMemberIdsPage(teamId, window).flatMap((userId) => {
        const user = users.findById(userId);
        const member = user ? toTeamMember(user) : null;
        if (!member) return [];
        const { id: _id, ...shown } = member;
        const own = byUser.get(userId) ?? [];
        return [{ ...shown, clients: own, outdated: own.some((client) => client.outdated) }];
      });
      return { team: { department: team.department, name: team.name }, items, total: team.memberCount, page, pageSize, pageCount };
    },
  };
}
