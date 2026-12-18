import {
  COLLECTION_LIMITS,
  type AssetCollectionDetailDto,
  type AssetCollectionMemberDto,
  type AssetTeamDto,
  type AutoCollectionDto,
  type AutoCollectionPersonDto,
  type AutoCollectionSettings,
  type CollectionLedgerDto,
  type CollectionLedgerKind,
  type CollectionListDto,
  type CollectionRequest,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { AutoCollection, AutoRequest } from '../collections/autoService.js';
import { toCollectionDto, type CollectionBook } from '../collections/book.js';
import type { CollectionNotifier } from '../collections/notifier.js';
import { savedLedgerKinds, type LedgerStore } from '../collections/ledgerStore.js';
import { toCollectionMemberDtos } from '../collections/presenter.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { SettleLedgers } from '../collections/settler.js';
import type { AssetAccess } from './access.js';
import { ASSET_SCOPE, type AssetCollectionState } from './collectionState.js';
import { toAssetLedgerDto, type SavedAssetLedger } from './ledgerContent.js';

const DEFAULT_WINDOW_MS = COLLECTION_LIMITS.defaultWindowHours * 60 * 60 * 1000;

/** 자산 관리자의 취합 관리: 요청, 기한 변경, 회수, 지난 취합 보기 */
export interface AssetManagementService {
  /** 취합 하나하나를 관리하기 전의 앱이 보내는 요청. 진행 중인 취합이 있으면 ASSET_COLLECTION_ACTIVE */
  send(manager: UserRecord): AssetTeamDto;
  request(manager: UserRecord, input: CollectionRequest): AssetTeamDto;
  changeDeadline(manager: UserRecord, id: string, deadline: string): AssetTeamDto;
  recall(manager: UserRecord, id: string): AssetTeamDto;
  list(manager: UserRecord): CollectionListDto;
  detail(manager: UserRecord, id: string): AssetCollectionDetailDto;
  member(manager: UserRecord, id: string, userId: string): AssetCollectionMemberDto;
  /** 취합이 끝났을 때의 관리대장. 남아 있지 않으면 COLLECTION_LEDGER_MISSING */
  ledger(manager: UserRecord, id: string, kind: CollectionLedgerKind): Promise<CollectionLedgerDto>;
  autoOf(manager: UserRecord): AutoCollectionDto;
  saveAuto(manager: UserRecord, input: AutoCollectionSettings): AutoCollectionDto;
  /** 자동 요청이 보낼 때가 됐다. 지금의 팀원 가운데 고른 사람에게 요청한다. */
  fireAuto(teamId: string, request: AutoRequest): void;
}

interface Deps {
  db: Db;
  access: AssetAccess;
  users: Pick<UserRepository, 'findById' | 'listByTeam'>;
  book: CollectionBook;
  collections: Pick<CollectionRepository, 'ledger'>;
  ledgers: Pick<LedgerStore<SavedAssetLedger>, 'read'>;
  settle: SettleLedgers;
  state: AssetCollectionState;
  notifier: CollectionNotifier;
  auto: AutoCollection;
  /** 취합 화면 */
  teamOf(teamId: string): AssetTeamDto;
  clock: Clock;
}

export function createAssetManagementService(deps: Deps): AssetManagementService {
  const { db, access, users, book, collections, ledgers, settle, state, notifier, auto, teamOf, clock } = deps;

  const peopleOf = (teamId: string): AutoCollectionPersonDto[] =>
    users.listByTeam(teamId).map(({ id, nickname, name }) => ({ userId: id, nickname, name }));

  const start = (teamId: string, { userIds: chosen, deadline, replaces, resign }: CollectionRequest): AssetTeamDto => {
    const userIds = users.listByTeam(teamId).map(({ id }) => id);
    const input = {
      teamId,
      scope: ASSET_SCOPE,
      deadline: deadline === undefined ? undefined : Date.parse(deadline),
      defaultDeadline: clock() + DEFAULT_WINDOW_MS,
      userIds,
      chosen,
      replaces,
      resign,
    };
    notifier.requested(inTransaction(db, () => book.request(input)), chosen);
    return teamOf(teamId);
  };

  return {
    send(manager) {
      const { teamId } = access.manager(manager);
      auto.assertOff(teamId);
      const current = state.current(teamId);
      if (current?.state === 'active') throw new AppError('ASSET_COLLECTION_ACTIVE');
      // 모두 서명했고 기한이 남았으면 같은 취합에서 다시 서명받는다. 기한은 이전 앱이 알던 대로 지금부터 센다.
      const deadline = new Date(clock() + DEFAULT_WINDOW_MS).toISOString();
      return start(teamId, { deadline, replaces: current?.open ? current.record.id : null });
    },

    request(manager, input) {
      const { teamId } = access.manager(manager);
      auto.assertOff(teamId);
      return start(teamId, input);
    },

    changeDeadline(manager, id, requested) {
      const { teamId } = access.manager(manager);
      const before = book.get(teamId, id);
      const deadline = Date.parse(requested);
      const after = inTransaction(db, () => book.changeDeadline(teamId, id, deadline));
      if (deadline !== before.record.deadline) notifier.deadlineChanged(after);
      return teamOf(teamId);
    },

    recall(manager, id) {
      const { teamId } = access.manager(manager);
      notifier.recalled(inTransaction(db, () => book.recall(teamId, id)));
      return teamOf(teamId);
    },

    list: (manager) => ({ collections: book.list(access.manager(manager).teamId).map(toCollectionDto) }),

    detail(manager, id) {
      const { teamId } = access.manager(manager);
      settle();
      const view = book.get(teamId, id);
      return {
        collection: toCollectionDto(view),
        ledgers: savedLedgerKinds(collections, view.record),
        members: toCollectionMemberDtos(view, users).map((member) => {
          const assets = state.signatureOf(view, member.userId)?.assets ?? null;
          return {
            ...member,
            assetCount: assets?.length ?? null,
            sharedCount: assets?.filter(({ ownerId }) => ownerId === null).length ?? null,
          };
        }),
      };
    },

    member(manager, id, userId) {
      const { teamId } = access.manager(manager);
      settle();
      const view = book.get(teamId, id);
      const member = toCollectionMemberDtos(view, users).find((item) => item.userId === userId);
      if (!member) throw new AppError('ASSET_NOT_FOUND', '팀원을 찾을 수 없습니다.');
      const deemed = member.status === 'deemed' ? ledgers.read(view.record)?.deemed : undefined;
      return {
        collection: toCollectionDto(view),
        member,
        signature: state.signatureOf(view, userId),
        deemedAssets: deemed?.find((item) => item.userId === userId)?.assets ?? null,
      };
    },

    async ledger(manager, id, kind) {
      const { teamId } = access.manager(manager);
      settle();
      const { record } = book.get(teamId, id);
      const content = kind === 'main' ? ledgers.read(record) : null;
      if (!content) throw new AppError('COLLECTION_LEDGER_MISSING');
      return toAssetLedgerDto(content);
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
      const members = new Set(users.listByTeam(teamId).map(({ id }) => id));
      const current = state.current(teamId);
      start(teamId, {
        // 팀을 나간 사람은 뺀다.
        ...(userIds === null ? {} : { userIds: userIds.filter((id) => members.has(id)) }),
        deadline: new Date(deadline).toISOString(),
        replaces: current?.open ? current.record.id : null,
        // 받은 서명은 그대로 둔다.
        resign: [],
      });
    },
  };
}
