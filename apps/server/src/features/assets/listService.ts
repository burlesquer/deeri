import { randomUUID } from 'node:crypto';
import {
  ASSET_LIMITS,
  type AssetItemRequest,
  type AssetListDto,
  type AssetOptionsDto,
  type AssetOptionsRequest,
  type AssetScope,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { AssetAccess } from './access.js';
import type { AssetCollectionState } from './collectionState.js';
import { toAssetDtos, type AssetInventory } from './inventory.js';
import type { AssetFields, AssetItemRepository, AssetRecord } from './itemRepository.js';
import type { AssetOptionsRepository } from './optionsRepository.js';

/** 드롭다운 목록과 자산 적기. 자산을 쓰는 요청은 모두 고친 뒤의 내 목록(/assets/mine 과 같은 것)을 돌려준다. */
export interface AssetListService {
  options(user: UserRecord): AssetOptionsDto;
  updateOptions(manager: UserRecord, input: AssetOptionsRequest): AssetOptionsDto;
  /** 내 자산. 자산 관리자는 그다음에 공용도 */
  mine(user: UserRecord): AssetListDto;
  createItem(user: UserRecord, input: AssetItemRequest): AssetListDto;
  updateItem(user: UserRecord, id: string, input: AssetItemRequest): AssetListDto;
  deleteItem(user: UserRecord, id: string): AssetListDto;
}

interface Deps {
  db: Db;
  access: AssetAccess;
  options: AssetOptionsRepository;
  items: AssetItemRepository;
  inventory: AssetInventory;
  state: Pick<AssetCollectionState, 'listChanged'>;
  clock: Clock;
}

/** 적을 곳: 그 팀의 한 사용자(내 자산) 또는 공용(ownerId가 null) */
interface Target {
  teamId: string;
  ownerId: string | null;
}

export function createAssetListService(deps: Deps): AssetListService {
  const { db, access, options, items, inventory, state, clock } = deps;

  /** 보낸 scope에 적을 수 있는지 확인한다: shared는 자산 관리자만. */
  const targetOf = (user: UserRecord, scope: AssetScope): Target => {
    if (scope === 'shared') return { teamId: access.manager(user).teamId, ownerId: null };
    return { teamId: access.member(user).teamId, ownerId: user.id };
  };

  const listOf = (user: UserRecord, teamId: string): AssetListDto => ({
    assets: toAssetDtos(inventory.listOf(teamId, user)),
  });

  /**
   * 목록을 고치고 고친 뒤의 목록을 돌려준다. 공용을 고칠 수 있는 사람은 자산 관리자뿐이고 공용은 그 사람의
   * 목록에 들어 있으므로, 고친 것은 언제나 고친 사람 자신의 목록이다: 진행 중인 취합에서 확인해 둔 것이 풀린다.
   */
  const change = (user: UserRecord, teamId: string, write: () => void): AssetListDto => {
    inTransaction(db, () => {
      write();
      state.listChanged(teamId, user.id);
    });
    return listOf(user, teamId);
  };

  const assertListed = (labels: readonly string[], value: string, what: string): void => {
    if (!labels.includes(value)) {
      throw new AppError('VALIDATION', `${what} 목록에 없는 값입니다. 목록에서 골라 주세요.`);
    }
  };

  /** 재발급 표시가 꺼져 있으면 시리얼번호와 재발급 요청은 남기지 않는다. */
  const fieldsOf = (teamId: string, input: AssetItemRequest): AssetFields => {
    const current = options.find(teamId);
    assertListed(current.categories, input.category, '구분');
    assertListed(current.purposes, input.purpose, '용도');
    return {
      category: input.category,
      assetCode: input.assetCode,
      purpose: input.purpose,
      note: input.note,
      reissue: input.reissue,
      serial: input.reissue ? input.serial : '',
      request: input.reissue ? input.request : '',
    };
  };

  /** 고칠 때는 scope를 바꿀 수 없다: 그 scope에 있는 자산이 아니면 없는 것으로 본다. */
  const assertExistsIn = (target: Target, id: string): void => {
    const record = items.findById(id);
    if (!record || record.teamId !== target.teamId || record.ownerId !== target.ownerId) {
      throw new AppError('ASSET_NOT_FOUND');
    }
  };

  /**
   * 지울 때는 scope를 보내지 않는다. 내 것이거나, 자산 관리자에게는 공용이어야 한다.
   * 다른 팀원의 것이거나 볼 수 없는 공용이면 없는 것으로 답한다.
   */
  const removable = (user: UserRecord, id: string): AssetRecord => {
    const membership = access.member(user);
    const record = items.findById(id);
    const isMine = record?.ownerId === user.id;
    const isShared = record?.ownerId === null && membership.assetManager;
    if (!record || record.teamId !== membership.teamId || !(isMine || isShared)) {
      throw new AppError('ASSET_NOT_FOUND');
    }
    return record;
  };

  return {
    options: (user) => options.find(access.member(user).teamId),

    updateOptions(manager, input) {
      const { teamId } = access.manager(manager);
      options.save(teamId, { categories: input.categories, purposes: input.purposes });
      return options.find(teamId);
    },

    mine: (user) => listOf(user, access.member(user).teamId),

    createItem(user, input) {
      const target = targetOf(user, input.scope);
      const fields = fieldsOf(target.teamId, input);
      if (items.countByOwner(target.teamId, target.ownerId) >= ASSET_LIMITS.itemsPerOwnerMax) {
        throw new AppError('VALIDATION', `${ASSET_LIMITS.itemsPerOwnerMax}건까지 적을 수 있습니다.`);
      }
      return change(user, target.teamId, () =>
        items.insert({ ...target, ...fields, id: randomUUID(), createdAt: clock() }),
      );
    },

    updateItem(user, id, input) {
      const target = targetOf(user, input.scope);
      assertExistsIn(target, id);
      const fields = fieldsOf(target.teamId, input);
      return change(user, target.teamId, () => items.update(id, fields));
    },

    deleteItem(user, id) {
      const record = removable(user, id);
      return change(user, record.teamId, () => items.delete(id));
    },
  };
}
