import type { WeeklyReportSignStatus } from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import { isActive, memberOf, type CollectionBook, type CollectionView } from '../collections/book.js';
import type { EntryRepository } from './entryRepository.js';
import { currentWeek, deadlineOf, weekCloseOf } from './week.js';

export interface SignState {
  /** 취합 요청 전이거나, 요청한 뒤에 들어온 사람이면 null */
  status: WeeklyReportSignStatus | null;
  signedAt: number | null;
  askedAgain: boolean;
}

/** 어떤 주의 사람들과 지금 취합 */
export interface WeekState {
  teamId: string;
  week: string;
  isCurrent: boolean;
  /** 그 주의 회수되지 않은 가장 최근 취합 */
  collection: CollectionView | null;
  /** 그 주의 기본 서명 기한 */
  defaultDeadline: number;
  /** 주간보고서 관리자, 나머지 팀원(가입 순), 그 주의 업무나 서명을 남기고 팀을 나간 사람 */
  members: readonly UserRecord[];
  isLeft(userId: string): boolean;
  signOf(userId: string): SignState;
  /**
   * 그 사람이 그 주의 업무를 고칠 수 있는지. 취합이 열려 있는 동안이고, 취합이 없으면 그 주가 끝날 때까지다.
   * 지난주의 취합은 그 대상만 고칠 수 있다.
   */
  canEdit(userId: string): boolean;
}

export interface WeeklyReportState {
  at(teamId: string, week: string): WeekState;
  current(teamId: string): WeekState;
  /** 팀에서 취합이 진행 중인 주. 여럿이면(모두 서명해 끝났던 주의 서명이 기한 전에 풀렸다) 가장 이른 주, 없으면 null */
  activeWeek(teamId: string): string | null;
  /** 내 서명을 기다리는 주. 여럿이면 가장 이른 주, 없으면 null */
  awaitedWeek(teamId: string, userId: string): string | null;
}

interface Deps {
  users: Pick<UserRepository, 'listByTeam' | 'findById'>;
  entries: Pick<EntryRepository, 'listByWeek'>;
  book: Pick<CollectionBook, 'current' | 'listOpen'>;
  isHoliday: (date: string) => boolean;
  clock: Clock;
}

const earliest = (views: readonly CollectionView[]): string | null => views.map(({ record }) => record.scope).sort()[0] ?? null;

const managerFirst = (members: readonly UserRecord[]): UserRecord[] => {
  const isManager = (member: UserRecord): boolean => member.membership?.weeklyReportManager === true;
  const byJoined = [...members].sort((a, b) => (a.membership?.joinedAt ?? 0) - (b.membership?.joinedAt ?? 0));
  return [...byJoined.filter(isManager), ...byJoined.filter((member) => !isManager(member))];
};

export function createWeeklyReportState(deps: Deps): WeeklyReportState {
  const { users, entries, book, isHoliday, clock } = deps;

  const at = (teamId: string, week: string): WeekState => {
    const collection = book.current(teamId, week);
    const isCurrent = week === currentWeek(clock());
    const team = users.listByTeam(teamId);
    const inTeam = new Set(team.map(({ id }) => id));
    const isLeft = (userId: string): boolean => !inTeam.has(userId);
    const traces = [...entries.listByWeek(teamId, week), ...(collection?.members ?? [])].map(({ userId }) => userId);
    const left = [...new Set(traces.filter(isLeft))].flatMap((id) => users.findById(id) ?? []);
    const present = team.filter((member) => (member.membership?.joinedAt ?? 0) < weekCloseOf(week));
    return {
      teamId,
      week,
      isCurrent,
      collection,
      defaultDeadline: deadlineOf(week, isHoliday),
      members: [...managerFirst(present), ...left],
      isLeft,
      signOf: (userId) => {
        const member = memberOf(collection, userId);
        return { status: member?.status ?? null, signedAt: member?.signedAt ?? null, askedAgain: member?.askedAgain ?? false };
      },
      canEdit: (userId) =>
        collection === null ? isCurrent : collection.open && (isCurrent || memberOf(collection, userId) !== null),
    };
  };

  return {
    at,
    current: (teamId) => at(teamId, currentWeek(clock())),
    activeWeek: (teamId) => earliest(book.listOpen(teamId).filter(isActive)),
    awaitedWeek: (teamId, userId) => earliest(book.listOpen(teamId).filter((view) => memberOf(view, userId)?.status === 'pending')),
  };
}
