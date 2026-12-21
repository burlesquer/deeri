import {
  COLLECTION_LIMITS,
  type AutoCollectionDto,
  type AutoCollectionPersonDto,
  type AutoCollectionSettings,
  type CollectionDetailDto,
  type CollectionLedgerDto,
  type CollectionLedgerKind,
  type CollectionListDto,
  type WelfareCollectionMemberDto,
  type WelfareCollectionRequest,
  type WelfareLedgerStatusDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import { MINUTE_MS, type Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { AutoCollection, AutoRequest } from '../collections/autoService.js';
import { isActive, toCollectionDto, type CollectionBook, type RequestedCollection } from '../collections/book.js';
import type { CollectionNotifier } from '../collections/notifier.js';
import { savedLedgerKinds, type LedgerStore } from '../collections/ledgerStore.js';
import { toCollectionDetailDto, toCollectionMemberDtos } from '../collections/presenter.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { SettleLedgers } from '../collections/settler.js';
import type { WelfareAccess } from './access.js';
import type { WelfareCaptureRepository } from './captureRepository.js';
import { deemedCapture, monthEndOf, signedCapture, usableCapture } from './captureStatus.js';
import type { CaptureStore } from './captureStore.js';
import { addMonths, assertMonthAllowed, currentMonth } from './dates.js';
import { toWelfareLedgerDto, type WelfareLedgerContent } from './ledgerContent.js';
import type { WelfareLedgerState } from './ledgerState.js';

/** 복후비 관리자의 취합 관리: 요청, 기한 변경, 회수, 지난 취합과 서명한 캡처 보기. 서명하지 않은 캡처는 관리자에게 내려가지 않는다. */
export interface WelfareManagementService {
  request(manager: UserRecord, input: WelfareCollectionRequest): WelfareLedgerStatusDto;
  changeDeadline(manager: UserRecord, id: string, deadline: string): WelfareLedgerStatusDto;
  recall(manager: UserRecord, id: string): WelfareLedgerStatusDto;
  list(manager: UserRecord): CollectionListDto;
  detail(manager: UserRecord, id: string): CollectionDetailDto;
  /** 그 취합에서 한 사람이 서명한 캡처 */
  member(manager: UserRecord, id: string, userId: string): WelfareCollectionMemberDto;
  /** 취합이 끝났을 때의 장부. 남아 있지 않으면 COLLECTION_LEDGER_MISSING */
  ledger(manager: UserRecord, id: string, kind: CollectionLedgerKind): Promise<CollectionLedgerDto>;
  autoOf(manager: UserRecord): AutoCollectionDto;
  saveAuto(manager: UserRecord, input: AutoCollectionSettings): AutoCollectionDto;
  /** 자동 요청이 보낼 때가 됐다. 지난달 장부를, 고른 사람 가운데 지금 캡처가 있는 사람에게 요청한다. */
  fireAuto(teamId: string, request: AutoRequest): void;
}

interface Deps {
  db: Db;
  access: Pick<WelfareAccess, 'manager'>;
  users: Pick<UserRepository, 'findById'>;
  captures: Pick<WelfareCaptureRepository, 'find'>;
  collections: Pick<CollectionRepository, 'signature' | 'ledger'>;
  store: Pick<CaptureStore, 'read'>;
  book: CollectionBook;
  ledger: WelfareLedgerState;
  savedLedgers: Pick<LedgerStore<WelfareLedgerContent>, 'read'>;
  settle: SettleLedgers;
  notifier: CollectionNotifier;
  auto: AutoCollection;
  clock: Clock;
}

export function createWelfareManagementService(deps: Deps): WelfareManagementService {
  const { db, access, users, captures, collections, store, book, ledger, savedLedgers, settle, notifier, auto, clock } = deps;

  const teamIdOf = (manager: UserRecord): string => access.manager(manager).membership.teamId;

  /** 장부에 들어가고 그 달의 캡처가 있는 사람만 서명할 수 있다. 캡처가 나중에 생기면 그때 더 요청한다. */
  const askable = (teamId: string, month: string): string[] => {
    const view = book.current(teamId, month);
    return ledger
      .people(teamId, month)
      .included.map(({ id }) => id)
      .filter((id) => usableCapture(captures.find(id, month), view) !== null);
  };

  /** 한 번에 한 달만 취합한다. 이 달의 열려 있는 취합에 더하는 요청은 새 취합이 아니므로 막지 않는다. */
  const assertNoOtherActive = (teamId: string, month: string): void => {
    if (book.current(teamId, month)?.open) return;
    const other = book.listOpen(teamId).find((view) => isActive(view) && view.record.scope !== month);
    if (!other) return;
    const label = `${Number(other.record.scope.slice(5))}월`;
    throw new AppError('COLLECTION_ACTIVE', `${label} 취합이 진행 중입니다. 끝난 뒤에 새로 요청해 주세요.`);
  };

  const open = (teamId: string, { month, userIds: chosen, deadline, replaces, resign }: WelfareCollectionRequest): RequestedCollection => {
    assertNoOtherActive(teamId, month);
    return book.request({
      teamId,
      scope: month,
      deadline: deadline === undefined ? undefined : Date.parse(deadline),
      defaultDeadline: clock() + COLLECTION_LIMITS.defaultWindowHours * 60 * MINUTE_MS,
      userIds: askable(teamId, month),
      chosen,
      replaces,
      resign,
    });
  };

  /** 자동 요청이 취합하는 달: 보내는 때의 지난달 */
  const autoMonth = (): string => addMonths(currentMonth(clock()), -1);

  const peopleOf = (teamId: string): AutoCollectionPersonDto[] => {
    const month = autoMonth();
    const ready = new Set(askable(teamId, month));
    return ledger
      .people(teamId, month)
      .included.map(({ id, nickname, name }) => ({ userId: id, nickname, name, noCapture: !ready.has(id) }));
  };

  return {
    request(manager, input) {
      const teamId = teamIdOf(manager);
      auto.assertOff(teamId);
      assertMonthAllowed(clock(), input.month);
      if (clock() < monthEndOf(input.month)) {
        throw new AppError('VALIDATION', '끝난 달만 취합을 요청할 수 있습니다.');
      }
      notifier.requested(inTransaction(db, () => open(teamId, input)), input.userIds);
      return ledger.statusOf(teamId, input.month);
    },

    changeDeadline(manager, id, requested) {
      const teamId = teamIdOf(manager);
      const before = book.get(teamId, id);
      const deadline = Date.parse(requested);
      const after = inTransaction(db, () => book.changeDeadline(teamId, id, deadline));
      if (deadline !== before.record.deadline) notifier.deadlineChanged(after);
      return ledger.statusOf(teamId, after.record.scope);
    },

    recall(manager, id) {
      const teamId = teamIdOf(manager);
      const recalled = inTransaction(db, () => book.recall(teamId, id));
      notifier.recalled(recalled);
      return ledger.statusOf(teamId, recalled.record.scope);
    },

    list: (manager) => ({ collections: book.list(teamIdOf(manager)).map(toCollectionDto) }),

    detail(manager, id) {
      const teamId = teamIdOf(manager);
      settle();
      const view = book.get(teamId, id);
      return toCollectionDetailDto(view, users, savedLedgerKinds(collections, view.record));
    },

    async ledger(manager, id, kind) {
      const teamId = teamIdOf(manager);
      settle();
      const { record } = book.get(teamId, id);
      const content = kind === 'main' ? savedLedgers.read(record) : null;
      if (!content) throw new AppError('COLLECTION_LEDGER_MISSING');
      const { fileName, base64 } = await toWelfareLedgerDto(content);
      return { fileName, base64 };
    },

    member(manager, id, userId) {
      const view = book.get(teamIdOf(manager), id);
      const { record } = view;
      const member = toCollectionMemberDtos(view, users).find((item) => item.userId === userId);
      if (!member) throw new AppError('WELFARE_CAPTURE_NOT_FOUND', '팀원을 찾을 수 없습니다.');
      const signature = member.status === 'signed' ? collections.signature(record, userId) : null;
      const found = captures.find(userId, record.scope);
      const ofDeemed = member.status === 'deemed' ? deemedCapture(found, record) : null;
      const capture = signature ? signedCapture(found, record.teamId, signature) : ofDeemed;
      const png = capture && store.read(capture.filePath);
      return {
        collection: toCollectionDto(view),
        member,
        capture: capture && png && {
          mime: 'image/png',
          base64: png.toString('base64'),
          width: capture.width,
          height: capture.height,
          strokes: signature?.strokes ?? null,
        },
      };
    },

    autoOf(manager) {
      const teamId = teamIdOf(manager);
      return auto.get(teamId, peopleOf(teamId));
    },

    saveAuto(manager, input) {
      const teamId = teamIdOf(manager);
      return auto.save(teamId, input, peopleOf(teamId));
    },

    fireAuto(teamId, { userIds, deadline }) {
      const month = autoMonth();
      const ready = askable(teamId, month);
      // 캡처가 없는 사람은 이번 달만 뺀다.
      const chosen = userIds === null ? ready : ready.filter((id) => userIds.includes(id));
      if (chosen.length === 0) throw new AppError('VALIDATION', '캡처가 있는 사람이 없습니다.');
      const current = book.current(teamId, month);
      const request = {
        month,
        userIds: chosen,
        deadline: new Date(deadline).toISOString(),
        replaces: current?.open ? current.record.id : null,
        // 받은 서명은 그대로 둔다.
        resign: [],
      };
      notifier.requested(inTransaction(db, () => open(teamId, request)), chosen);
    },
  };
}
