import { randomUUID } from 'node:crypto';
import type {
  AssetCollectionDto,
  AssetConfirmRequest,
  AssetDto,
  AssetLedgerDto,
  AssetMemberDetailDto,
  AssetOverviewDto,
  AssetSignatureDto,
  AssetTeamDto,
  AssetTeamMemberDto,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { TeamRepository } from '../teams/repository.js';
import type { TeamMessenger } from '../welfare/teamMessenger.js';
import type { AssetAccess } from './access.js';
import type { AssetCollectionRepository, CollectionRecord } from './collectionRepository.js';
import { targetOf, type CollectionState, type TeamState } from './collectionState.js';
import { countAssets, SHARED_LABEL, toAssetDtos, type AssetInventory } from './inventory.js';
import { assetLedgerFileName, buildAssetLedger } from './ledger.js';
import { collectionRequestMessage } from './messages.js';
import { deadlineOf } from './status.js';

/** 취합: 팀원의 확인(서명)과, 자산 관리자의 팀 전체 보기·알림 보내기·관리대장 */
export interface AssetCollectionService {
  overview(user: UserRecord): AssetOverviewDto;
  /**
   * 서명해 확인한다. 진행 중인 취합이 없거나 내가 확인 전(pending)이 아니면 ASSET_SUBMIT_CLOSED,
   * 서명한 확인서에 그려진 목록이 지금의 내 목록과 다르면 ASSET_LIST_CHANGED
   */
  confirm(user: UserRecord, input: AssetConfirmRequest): AssetOverviewDto;
  /**
   * 가장 최근 취합에서 내가 한 서명과 그때의 목록. 지금 confirmed가 아니면 ASSET_NOT_FOUND.
   * 지금 자산 관리자가 아니면 그때 목록에 있던 공용은 빼고 준다(공용은 자산 관리자만 본다).
   */
  signature(user: UserRecord): AssetSignatureDto;
  team(manager: UserRecord): AssetTeamDto;
  /** 팀원 한 명의 자산과 서명. 같은 팀 팀원이 아니면 ASSET_NOT_FOUND */
  member(manager: UserRecord, userId: string): AssetMemberDetailDto;
  /** 취합 알림을 보낸다. 진행 중인 취합이 있으면 ASSET_COLLECTION_ACTIVE */
  send(manager: UserRecord): AssetTeamDto;
  ledger(manager: UserRecord): Promise<AssetLedgerDto>;
}

interface Deps {
  db: Db;
  access: AssetAccess;
  users: UserRepository;
  teams: TeamRepository;
  collections: AssetCollectionRepository;
  state: CollectionState;
  inventory: AssetInventory;
  messenger: TeamMessenger;
  clock: Clock;
}

const iso = (epochMs: number): string => new Date(epochMs).toISOString();

function toCollectionDto({ collection, active }: TeamState): AssetCollectionDto | null {
  if (!collection) return null;
  return {
    id: collection.id,
    requestedAt: iso(collection.requestedAt),
    deadline: iso(deadlineOf(collection)),
    active,
  };
}

/** 그 취합에서 한 사람의 상태와 확인한 때. 대상이 아니면 둘 다 null */
function confirmationOf(teamState: TeamState, userId: string): Pick<AssetTeamMemberDto, 'status' | 'confirmedAt'> {
  const target = targetOf(teamState, userId);
  if (!target) return { status: null, confirmedAt: null };
  const { confirmedAt } = target.submission;
  return { status: target.status, confirmedAt: confirmedAt === null ? null : iso(confirmedAt) };
}

/** 확인서에 그려진 줄이 이 목록과 같은 자산, 같은 순서인지 */
const sameIds = (assets: readonly AssetDto[], ids: readonly string[]): boolean =>
  assets.length === ids.length && assets.every((asset, index) => asset.id === ids[index]);

/** 관리대장의 사용자·담당자 칸: 실명, 없으면 닉네임 */
const ledgerNameOf = (user: Pick<UserRecord, 'name' | 'nickname'>): string => user.name ?? user.nickname;

/** 자산 관리자를 맨 앞에 둔다. 나머지는 받은 순서(가입 순) 그대로다. */
const managerFirst = (members: readonly UserRecord[]): UserRecord[] => [
  ...members.filter((member) => member.membership?.assetManager === true),
  ...members.filter((member) => member.membership?.assetManager !== true),
];

export function createAssetCollectionService(deps: Deps): AssetCollectionService {
  const { db, access, users, teams, collections, state, inventory, messenger, clock } = deps;

  const overviewOf = (user: UserRecord): AssetOverviewDto => {
    const { teamId, assetManager } = access.member(user);
    const team = teams.findById(teamId);
    const manager = team ? users.findById(team.assetManagerUserId) : null;
    const teamState = state.team(teamId);
    const { status, confirmedAt } = confirmationOf(teamState, user.id);
    return {
      isManager: assetManager,
      managerNickname: manager?.nickname ?? '',
      collection: toCollectionDto(teamState),
      myStatus: status,
      confirmedAt,
      // pending은 진행 중인 취합에만 있는 상태다.
      badge: status === 'pending',
    };
  };

  const memberDtoOf = (teamId: string, teamState: TeamState, member: UserRecord): AssetTeamMemberDto => {
    const [own, shared] = inventory.listOf(teamId, member);
    const sharedCount = shared?.assets.length ?? 0;
    return {
      userId: member.id,
      nickname: member.nickname,
      name: member.name,
      character: member.character,
      ...confirmationOf(teamState, member.id),
      assetCount: (own?.assets.length ?? 0) + sharedCount,
      sharedCount,
    };
  };

  const teamOf = (teamId: string): AssetTeamDto => {
    const teamState = state.team(teamId);
    const groups = inventory.team(teamId);
    return {
      collection: toCollectionDto(teamState),
      members: managerFirst(inventory.members(teamId)).map((member) => memberDtoOf(teamId, teamState, member)),
      canSend: !teamState.active,
      ledgerReady: !teamState.active,
      counts: {
        assets: countAssets(groups),
        reissues: groups.reduce((sum, group) => sum + group.assets.filter((asset) => asset.reissue).length, 0),
      },
    };
  };

  /** 서명은 지금 확인한 상태일 때만 보여 준다. */
  const signatureOf = (teamState: TeamState, userId: string): AssetSignatureDto | null => {
    if (!teamState.collection || targetOf(teamState, userId)?.status !== 'confirmed') return null;
    const signature = collections.signature(teamState.collection.id, userId);
    if (!signature) return null;
    return { userId, signedAt: iso(signature.signedAt), strokes: signature.strokes, assets: signature.assets };
  };

  return {
    overview: overviewOf,

    confirm(user, input) {
      const { teamId } = access.member(user);
      // 서명과 함께 남기는 목록이 서명하는 순간의 것이 되도록, 확인하고 읽고 적는 것을 한 트랜잭션으로 묶는다.
      inTransaction(db, () => {
        const teamState = state.team(teamId);
        if (!teamState.collection || targetOf(teamState, user.id)?.status !== 'pending') {
          throw new AppError('ASSET_SUBMIT_CLOSED');
        }
        const assets = toAssetDtos(inventory.listOf(teamId, user));
        if (!sameIds(assets, input.assetIds)) throw new AppError('ASSET_LIST_CHANGED');
        collections.confirm(teamState.collection.id, user.id, { strokes: input.strokes, assets }, clock());
      });
      return overviewOf(user);
    },

    signature(user) {
      const { teamId, assetManager } = access.member(user);
      const signature = signatureOf(state.team(teamId), user.id);
      if (!signature) throw new AppError('ASSET_NOT_FOUND', '서명을 찾을 수 없습니다.');
      if (assetManager || signature.assets === null) return signature;
      return { ...signature, assets: signature.assets.filter((asset) => asset.ownerId !== null) };
    },

    team: (manager) => teamOf(access.manager(manager).teamId),

    member(manager, userId) {
      const { teamId } = access.manager(manager);
      const member = users.findById(userId);
      if (!member || member.membership?.teamId !== teamId) {
        throw new AppError('ASSET_NOT_FOUND', '팀원을 찾을 수 없습니다.');
      }
      const teamState = state.team(teamId);
      return {
        member: memberDtoOf(teamId, teamState, member),
        assets: toAssetDtos(inventory.listOf(teamId, member)),
        signature: signatureOf(teamState, userId),
      };
    },

    send(manager) {
      const { teamId } = access.manager(manager);
      if (state.team(teamId).active) throw new AppError('ASSET_COLLECTION_ACTIVE');
      // 지금의 팀원이 대상이다. 이 뒤에 들어온 사람은 다음 취합부터 대상이 된다.
      const targets = users.listByTeam(teamId);
      const collection: CollectionRecord = { id: randomUUID(), teamId, requestedAt: clock() };
      const targetIds = targets.map((target) => target.id);
      inTransaction(db, () => collections.replace(collection, targetIds));
      const text = collectionRequestMessage(deadlineOf(collection));
      for (const target of targets) messenger.send(teamId, target.slackId, text);
      return teamOf(teamId);
    },

    async ledger(manager) {
      const { teamId } = access.manager(manager);
      const team = teams.findById(teamId);
      if (!team) throw new AppError('NOT_IN_TEAM');
      if (state.team(teamId).active) throw new AppError('ASSET_LEDGER_NOT_READY');
      const assetManager = users.findById(team.assetManagerUserId);
      const workbook = await buildAssetLedger({
        department: team.department,
        teamName: team.name,
        managerName: assetManager ? ledgerNameOf(assetManager) : '',
        assets: inventory.team(teamId).flatMap(({ owner, assets }) => {
          const user = owner ? ledgerNameOf(owner) : SHARED_LABEL;
          return assets.map(({ category, assetCode, purpose, note, reissue, request, serial }) => ({
            category,
            assetCode,
            user,
            purpose,
            note,
            reissue,
            request,
            serial,
          }));
        }),
      });
      return {
        fileName: assetLedgerFileName(team.department, team.name),
        base64: workbook.toString('base64'),
      };
    },
  };
}
