import type {
  AutoCollectionDto,
  AutoCollectionPersonDto,
  AutoCollectionSettings,
  CollectionDetailDto,
  CollectionLedgerDto,
  CollectionLedgerKind,
  CollectionListDto,
  WeeklyReportCollectionMemberDto,
  WeeklyReportCollectionRequest,
  WeeklyReportEntryDto,
  WeeklyReportTeamDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { AutoCollection, AutoRequest } from '../collections/autoService.js';
import { isActive, toCollectionDto, type CollectionBook, type CollectionView } from '../collections/book.js';
import type { CollectionNotifier } from '../collections/notifier.js';
import { savedLedgerKinds, type LedgerStore } from '../collections/ledgerStore.js';
import { toCollectionDetailDto, toCollectionMemberDtos } from '../collections/presenter.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { SettleLedgers } from '../collections/settler.js';
import type { WeeklyReportAccess } from './access.js';
import type { EntryRepository } from './entryRepository.js';
import { toDetailLedgerDto, toFinalLedgerDto, type DetailContent, type FinalLedgers } from './ledgerContent.js';
import { weekRangeText } from './messages.js';
import { toEntryDto } from './presenter.js';
import { readSnapshot } from './snapshot.js';
import type { WeeklyReportState, WeekState } from './state.js';
import { currentWeek, resolveWeek } from './week.js';

/** 주간보고서 관리자의 취합 관리: 요청, 기한 변경, 회수, 지난 취합 보기 */
export interface WeeklyReportCollectionService {
  /**
   * 지난주도 요청할 수 있다. 열려 있는 동안 대상은 그 주의 업무를 고칠 수 있다.
   * 한 번에 한 주만 취합한다: 다른 주의 취합이 진행 중이면 COLLECTION_ACTIVE
   */
  request(manager: UserRecord, input: WeeklyReportCollectionRequest): WeeklyReportTeamDto;
  changeDeadline(manager: UserRecord, id: string, deadline: string): WeeklyReportTeamDto;
  recall(manager: UserRecord, id: string): WeeklyReportTeamDto;
  list(manager: UserRecord): CollectionListDto;
  detail(manager: UserRecord, id: string): CollectionDetailDto;
  /** 서명한 사람은 그때의 업무와 서명, 하지 않은 사람은 지금 남아 있는 그 주의 업무 */
  member(manager: UserRecord, id: string, userId: string): WeeklyReportCollectionMemberDto;
  /** 개인별(main)은 취합이 끝났을 때의 업무, 최종(final)은 마지막으로 정리한 글. 없으면 COLLECTION_LEDGER_MISSING */
  ledger(manager: UserRecord, id: string, kind: CollectionLedgerKind): Promise<CollectionLedgerDto>;
  autoOf(manager: UserRecord): AutoCollectionDto;
  saveAuto(manager: UserRecord, input: AutoCollectionSettings): AutoCollectionDto;
  /** 자동 요청이 보낼 때가 됐다. 이번 주의 취합을, 지금의 팀원 가운데 고른 사람에게 요청한다. */
  fireAuto(teamId: string, request: AutoRequest): void;
}

export interface StartInput {
  /** 생략하면 열려 있는 취합은 그 기한 그대로, 새 취합은 그 주의 기본 기한 */
  deadline?: number | undefined;
  /** 서명을 요청할 사람. 생략하면 모두 */
  chosen?: readonly string[] | undefined;
  replaces: string | null;
  resign?: readonly string[] | undefined;
}

/** 그 주의 취합을 요청하고 알린다. */
export type StartCollection = (target: WeekState, input: StartInput) => void;

interface StartDeps {
  db: Db;
  book: CollectionBook;
  notifier: CollectionNotifier;
  finals: FinalLedgers;
  settle: SettleLedgers;
}

export function createStartCollection({ db, book, notifier, finals, settle }: StartDeps): StartCollection {
  /** 한 번에 한 주만 취합한다(복후비의 한 달과 같다). 이 주의 열려 있는 취합에 더하는 요청은 새 취합이 아니므로 막지 않는다. */
  const assertNoOtherActive = ({ teamId, week, collection }: WeekState): void => {
    if (collection?.open) return;
    // 화면의 카드(activeWeek)와 같은 주를 말한다: 이른 주부터.
    const [other] = book
      .list(teamId)
      .filter((view) => isActive(view) && view.record.scope !== week)
      .map(({ record }) => record.scope)
      .sort();
    if (other === undefined) return;
    throw new AppError('COLLECTION_ACTIVE', `${weekRangeText(other)} 취합이 진행 중입니다. 끝난 뒤에 새로 요청해 주세요.`);
  };

  return (target, { deadline, chosen, replaces, resign }) => {
    assertNoOtherActive(target);
    const { teamId, week, defaultDeadline, members, isLeft } = target;
    // 앞 취합의 내용을 먼저 남긴다.
    settle();
    finals.keep(teamId, week);
    const userIds = members.filter(({ id }) => !isLeft(id)).map(({ id }) => id);
    const input = { teamId, scope: week, deadline, defaultDeadline, userIds, chosen, replaces, resign };
    notifier.requested(inTransaction(db, () => book.request(input)), chosen);
  };
}

interface Deps extends StartDeps {
  access: WeeklyReportAccess;
  users: Pick<UserRepository, 'findById'>;
  entries: Pick<EntryRepository, 'listOf'>;
  collections: CollectionRepository;
  state: WeeklyReportState;
  start: StartCollection;
  details: Pick<LedgerStore<DetailContent>, 'read'>;
  auto: AutoCollection;
  /** 그 주의 취합 화면 */
  teamOf(current: WeekState): WeeklyReportTeamDto;
  clock: Clock;
}

export function createWeeklyReportCollectionService(deps: Deps): WeeklyReportCollectionService {
  const { db, access, users, entries, collections, book, notifier, finals, settle, details, state, start, auto, teamOf, clock } = deps;

  const teamAt = (teamId: string, week: string): WeeklyReportTeamDto => teamOf(state.at(teamId, week));

  const currentEntries = ({ record }: CollectionView, userId: string): WeeklyReportEntryDto[] =>
    entries.listOf(record.teamId, record.scope, userId).map(toEntryDto);

  /** 지금 팀에 있는 사람 */
  const presentOf = (current: WeekState): readonly UserRecord[] => current.members.filter(({ id }) => !current.isLeft(id));

  const peopleOf = (teamId: string): AutoCollectionPersonDto[] =>
    presentOf(state.at(teamId, currentWeek(clock()))).map(({ id, nickname, name }) => ({ userId: id, nickname, name }));

  return {
    request(manager, input) {
      const { teamId } = access.manager(manager);
      auto.assertOff(teamId);
      const target = state.at(teamId, resolveWeek(clock(), input.week));
      const deadline = input.deadline === undefined ? undefined : Date.parse(input.deadline);
      start(target, { deadline, chosen: input.userIds, replaces: input.replaces, resign: input.resign });
      return teamAt(teamId, target.week);
    },

    changeDeadline(manager, id, requested) {
      const { teamId } = access.manager(manager);
      const before = book.get(teamId, id);
      const deadline = Date.parse(requested);
      const after = inTransaction(db, () => book.changeDeadline(teamId, id, deadline));
      if (deadline !== before.record.deadline) notifier.deadlineChanged(after);
      return teamAt(teamId, before.record.scope);
    },

    recall(manager, id) {
      const { teamId } = access.manager(manager);
      const recalled = inTransaction(db, () => book.recall(teamId, id));
      notifier.recalled(recalled);
      return teamAt(teamId, recalled.record.scope);
    },

    list: (manager) => ({ collections: book.list(access.manager(manager).teamId).map(toCollectionDto) }),

    detail(manager, id) {
      const { teamId } = access.manager(manager);
      settle();
      const view = book.get(teamId, id);
      const saved = savedLedgerKinds(collections, view.record).filter((kind) => kind === 'main');
      return toCollectionDetailDto(view, users, finals.of(view) ? [...saved, 'final'] : saved);
    },

    async ledger(manager, id, kind) {
      const { teamId } = access.manager(manager);
      settle();
      const view = book.get(teamId, id);
      if (kind === 'main') {
        const content = details.read(view.record);
        if (content) return toDetailLedgerDto(content);
      } else {
        const content = finals.of(view);
        if (content) return toFinalLedgerDto(content);
      }
      throw new AppError('COLLECTION_LEDGER_MISSING');
    },

    member(manager, id, userId) {
      const { teamId } = access.manager(manager);
      settle();
      const view = book.get(teamId, id);
      const member = toCollectionMemberDtos(view, users).find((item) => item.userId === userId);
      if (!member) throw new AppError('WEEKLY_REPORT_NOT_FOUND', '팀원을 찾을 수 없습니다.');
      const signature = collections.signature(view.record, userId);
      // 자동 서명이면 취합이 끝났을 때 적혀 있던 업무를 보여 준다.
      const saved = member.status === 'deemed' ? details.read(view.record) : null;
      const deemed = saved && [...(saved.people.find((person) => person.userId === userId)?.entries ?? [])];
      return {
        collection: toCollectionDto(view),
        member,
        entries: readSnapshot(signature?.content ?? null) ?? deemed ?? currentEntries(view, userId),
        strokes: signature?.strokes ?? null,
      };
    },

    autoOf(manager) {
      const { teamId } = access.manager(manager);
      return auto.get(teamId, peopleOf(teamId));
    },

    saveAuto(manager, input) {
      const { teamId } = access.manager(manager);
      return auto.save(teamId, input, peopleOf(teamId));
    },

    fireAuto(teamId, { userIds, deadline }) {
      const target = state.at(teamId, currentWeek(clock()));
      const present = new Set(presentOf(target).map(({ id }) => id));
      start(target, {
        deadline,
        // 팀을 나간 사람은 뺀다.
        chosen: userIds === null ? undefined : userIds.filter((id) => present.has(id)),
        replaces: target.collection?.open ? target.collection.record.id : null,
        // 받은 서명은 그대로 둔다.
        resign: [],
      });
    },
  };
}
