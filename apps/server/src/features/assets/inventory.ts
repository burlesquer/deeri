import type { AssetDto } from '@deeri/shared';
import type { UserRecord, UserRepository } from '../auth/userRepository.js';
import type { AssetItemRepository, AssetRecord } from './itemRepository.js';

export const SHARED_LABEL = '공용';

/** 한 사용자(또는 공용)의 자산. owner가 null이면 공용 */
export interface InventoryGroup {
  owner: UserRecord | null;
  assets: AssetRecord[];
}

/** 화면에 보일 사용자 이름: `닉네임 (이름)` 또는 닉네임, 공용이면 '공용' */
export function ownerLabelOf(owner: Pick<UserRecord, 'nickname' | 'name'> | null): string {
  if (!owner) return SHARED_LABEL;
  return owner.name ? `${owner.nickname} (${owner.name})` : owner.nickname;
}

function toAssetDto(record: AssetRecord, ownerLabel: string): AssetDto {
  return {
    id: record.id,
    ownerId: record.ownerId,
    ownerLabel,
    category: record.category,
    assetCode: record.assetCode,
    purpose: record.purpose,
    note: record.note,
    reissue: record.reissue,
    serial: record.serial,
    request: record.request,
  };
}

/** 묶음을 순서대로 이어 붙인 목록 */
export function toAssetDtos(groups: readonly InventoryGroup[]): AssetDto[] {
  return groups.flatMap((group) => group.assets.map((record) => toAssetDto(record, ownerLabelOf(group.owner))));
}

export const countAssets = (groups: readonly InventoryGroup[]): number =>
  groups.reduce((sum, group) => sum + group.assets.length, 0);

/** 누구의 자산을 어떤 순서로 읽는지 한곳에서 정한다(목록, 건수, 관리대장이 같은 순서를 쓴다). */
export interface AssetInventory {
  /** 지금의 팀원, 가입한 순서대로 */
  members(teamId: string): UserRecord[];
  /** 한 팀원의 목록: 본인 것, 그 사람이 자산 관리자면 그다음에 공용 */
  listOf(teamId: string, member: UserRecord): InventoryGroup[];
  /** 팀 전체: 팀원(가입 순) → 공용 */
  team(teamId: string): InventoryGroup[];
}

interface Deps {
  users: Pick<UserRepository, 'listByTeam'>;
  items: Pick<AssetItemRepository, 'listByOwner'>;
}

/** listByTeam은 팀 관리자를 맨 앞에 둔다. 자산 목록과 관리대장은 관리자가 누구든 가입한 순서대로 적는다. */
const byJoinOrder = (members: readonly UserRecord[]): UserRecord[] =>
  [...members].sort((a, b) => (a.membership?.joinedAt ?? 0) - (b.membership?.joinedAt ?? 0));

export function createAssetInventory({ users, items }: Deps): AssetInventory {
  const of = (teamId: string, owner: UserRecord | null): InventoryGroup => ({
    owner,
    assets: items.listByOwner(teamId, owner?.id ?? null),
  });
  const members = (teamId: string): UserRecord[] => byJoinOrder(users.listByTeam(teamId));

  return {
    members,
    listOf: (teamId, member) => [
      of(teamId, member),
      ...(member.membership?.assetManager === true ? [of(teamId, null)] : []),
    ],
    team: (teamId) => [...members(teamId), null].map((owner) => of(teamId, owner)),
  };
}
