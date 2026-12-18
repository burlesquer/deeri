import type {
  AssetConfirmRequest,
  AssetDto,
  AssetLedgerDto,
  AssetMemberDetailDto,
  AssetMyCollectionsDto,
  AssetMySheetDto,
  AssetOverviewDto,
  AssetSignatureDto,
  AssetTeamDto,
  AssetTeamMemberDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import { isActive, isEnded, memberOf, toCollectionDto, type CollectionBook, type CollectionView } from '../collections/book.js';
import type { LedgerStore } from '../collections/ledgerStore.js';
import type { CollectionRepository } from '../collections/repository.js';
import type { SettleLedgers } from '../collections/settler.js';
import type { TeamRepository } from '../teams/repository.js';
import type { AssetAccess } from './access.js';
import { confirmationOf, isListChanged, toAssetCollectionDto, writeSignedList, type AssetCollectionState } from './collectionState.js';
import { countAssets, toAssetDtos, type AssetInventory } from './inventory.js';
import { toAssetLedgerDto, type AssetLedgerContent, type SavedAssetLedger } from './ledgerContent.js';

/** 취합: 팀원의 확인(서명)과, 자산 관리자의 팀 전체 보기·관리대장. 요청·회수는 managementService에 있다. */
export interface AssetCollectionService {
  overview(user: UserRecord): AssetOverviewDto;
  /**
   * 서명해 확인한다. 진행 중인 취합이 없거나 내가 확인 전(pending)이 아니면 ASSET_SUBMIT_CLOSED,
   * 서명한 확인서에 그려진 목록이 지금의 내 목록과 다르면 ASSET_LIST_CHANGED
   */
  confirm(user: UserRecord, input: AssetConfirmRequest): AssetOverviewDto;
  /**
   * 내가 한 서명과 그때의 목록. 취합을 정하지 않으면 가장 최근 것. 서명하지 않았으면 ASSET_NOT_FOUND.
   * 지금 자산 관리자가 아니면 그때 목록에 있던 공용은 빼고 준다(공용은 자산 관리자만 본다).
   */
  signature(user: UserRecord, collectionId?: string): AssetSignatureDto;
  /** 내가 대상이었던 취합. 최근 것부터, 회수된 것은 뺀다. */
  mine(user: UserRecord): AssetMyCollectionsDto;
  /** 끝난 취합에 남은 내 목록과 서명. 내가 대상이 아니었거나 회수됐으면 ASSET_NOT_FOUND */
  mySheet(user: UserRecord, collectionId: string): AssetMySheetDto;
  teamOf(teamId: string): AssetTeamDto;
  team(manager: UserRecord): AssetTeamDto;
  /** 팀원 한 명의 자산과 서명. 같은 팀 팀원이 아니면 ASSET_NOT_FOUND */
  member(manager: UserRecord, userId: string): AssetMemberDetailDto;
  ledger(manager: UserRecord): Promise<AssetLedgerDto>;
}

interface Deps {
  db: Db;
  access: AssetAccess;
  users: UserRepository;
  teams: TeamRepository;
  collections: Pick<CollectionRepository, 'sign'>;
  book: Pick<CollectionBook, 'list' | 'get'>;
  state: AssetCollectionState;
  inventory: AssetInventory;
  ledgerContent: AssetLedgerContent;
  ledgers: Pick<LedgerStore<SavedAssetLedger>, 'read'>;
  settle: SettleLedgers;
  clock: Clock;
}

/** 확인서에 그려진 줄이 이 목록과 같은 자산, 같은 순서인지 */
const sameIds = (assets: readonly AssetDto[], ids: readonly string[]): boolean =>
  assets.length === ids.length && assets.every((asset, index) => asset.id === ids[index]);

/** 자산 관리자를 맨 앞에 둔다. 나머지는 받은 순서(가입 순) 그대로다. */
const managerFirst = (members: readonly UserRecord[]): UserRecord[] => [
  ...members.filter((member) => member.membership?.assetManager === true),
  ...members.filter((member) => member.membership?.assetManager !== true),
];

/** 공용은 지금의 자산 관리자만 본다. */
const visibleTo = (assetManager: boolean, assets: AssetDto[] | null): AssetDto[] | null =>
  assetManager ? assets : (assets?.filter((asset) => asset.ownerId !== null) ?? null);

export function createAssetCollectionService(deps: Deps): AssetCollectionService {
  const { db, access, users, teams, collections, book, state, inventory, ledgerContent, ledgers, settle, clock } = deps;

  const overviewOf = (user: UserRecord): AssetOverviewDto => {
    const { teamId, assetManager } = access.member(user);
    const team = teams.findById(teamId);
    const manager = team ? users.findById(team.assetManagerUserId) : null;
    const current = state.current(teamId);
    const { status, confirmedAt, askedAgain } = confirmationOf(current, user.id);
    return {
      isManager: assetManager,
      managerNickname: manager?.nickname ?? '',
      collection: toAssetCollectionDto(current),
      myStatus: status,
      confirmedAt,
      askedAgain,
      // pending은 진행 중인 취합에만 있는 상태다.
      badge: status === 'pending',
    };
  };

  const memberDtoOf = (teamId: string, current: CollectionView | null, member: UserRecord): AssetTeamMemberDto => {
    const groups = inventory.listOf(teamId, member);
    const [own, shared] = groups;
    const signed = state.signatureOf(current, member.id)?.assets ?? null;
    const sharedCount = shared?.assets.length ?? 0;
    return {
      userId: member.id,
      nickname: member.nickname,
      name: member.name,
      character: member.character,
      ...confirmationOf(current, member.id),
      listChanged: signed !== null && isListChanged(signed, toAssetDtos(groups)),
      assetCount: (own?.assets.length ?? 0) + sharedCount,
      sharedCount,
    };
  };

  const teamOf = (teamId: string): AssetTeamDto => {
    const current = state.current(teamId);
    const active = isActive(current);
    const groups = inventory.team(teamId);
    return {
      collection: toAssetCollectionDto(current),
      members: managerFirst(inventory.members(teamId)).map((member) => memberDtoOf(teamId, current, member)),
      canSend: !active,
      ledgerReady: isEnded(current),
      counts: {
        assets: countAssets(groups),
        reissues: groups.reduce((sum, group) => sum + group.assets.filter((asset) => asset.reissue).length, 0),
      },
    };
  };

  /** 다른 팀의 취합이면 없는 것으로 답한다. */
  const findOwn = (teamId: string, id: string): CollectionView | null =>
    book.list(teamId).find(({ record }) => record.id === id) ?? null;

  return {
    overview: overviewOf,
    teamOf,

    confirm(user, input) {
      const { teamId } = access.member(user);
      // 서명과 함께 남기는 목록이 서명하는 순간의 것이 되도록, 확인하고 읽고 적는 것을 한 트랜잭션으로 묶는다.
      inTransaction(db, () => {
        const current = state.current(teamId);
        if (!current || memberOf(current, user.id)?.status !== 'pending') {
          throw new AppError('ASSET_SUBMIT_CLOSED');
        }
        const assets = toAssetDtos(inventory.listOf(teamId, user));
        if (!sameIds(assets, input.assetIds)) throw new AppError('ASSET_LIST_CHANGED');
        const signed = { strokes: input.strokes, content: writeSignedList(assets) };
        collections.sign(current.record, user.id, signed, clock());
      });
      return overviewOf(user);
    },

    signature(user, collectionId) {
      const { teamId, assetManager } = access.member(user);
      const view = collectionId === undefined ? state.current(teamId) : findOwn(teamId, collectionId);
      const signature = state.signatureOf(view, user.id);
      if (!signature) throw new AppError('ASSET_NOT_FOUND', '서명을 찾을 수 없습니다.');
      return { ...signature, assets: visibleTo(assetManager, signature.assets) };
    },

    mine(user) {
      const { teamId } = access.member(user);
      return {
        collections: book.list(teamId).flatMap((view) => {
          const member = memberOf(view, user.id);
          if (!member || view.state === 'recalled') return [];
          const signedAt = member.signedAt === null ? null : new Date(member.signedAt).toISOString();
          return [{ ...toCollectionDto(view), status: member.status, signedAt }];
        }),
      };
    },

    mySheet(user, collectionId) {
      const { teamId, assetManager } = access.member(user);
      settle();
      const view = findOwn(teamId, collectionId);
      const member = memberOf(view, user.id);
      if (!view || !member || view.state === 'recalled') throw new AppError('ASSET_NOT_FOUND', '취합을 찾을 수 없습니다.');
      const signed = state.signatureOf(view, user.id);
      const deemed = member.status === 'deemed' ? ledgers.read(view.record)?.deemed : undefined;
      const assets = signed ? signed.assets : (deemed?.find(({ userId }) => userId === user.id)?.assets ?? null);
      const visible = visibleTo(assetManager, assets);
      return { signature: signed && { ...signed, assets: visible }, assets: visible };
    },

    team: (manager) => teamOf(access.manager(manager).teamId),

    member(manager, userId) {
      const { teamId } = access.manager(manager);
      const member = users.findById(userId);
      if (!member || member.membership?.teamId !== teamId) {
        throw new AppError('ASSET_NOT_FOUND', '팀원을 찾을 수 없습니다.');
      }
      const current = state.current(teamId);
      return {
        member: memberDtoOf(teamId, current, member),
        assets: toAssetDtos(inventory.listOf(teamId, member)),
        signature: state.signatureOf(current, userId),
      };
    },

    async ledger(manager) {
      const { teamId } = access.manager(manager);
      if (!isEnded(state.current(teamId))) throw new AppError('ASSET_LEDGER_NOT_READY');
      const content = ledgerContent(teamId);
      if (!content) throw new AppError('NOT_IN_TEAM');
      return toAssetLedgerDto(content);
    },
  };
}
