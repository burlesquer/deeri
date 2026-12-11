import { AppError } from '../../lib/errors.js';
import type { TeamMembership, UserRecord } from '../auth/userRepository.js';

/** 팀 자산 접근 규칙. 확인 순서: 팀원(NOT_IN_TEAM) → (공용·관리 메뉴) 자산 관리자(FORBIDDEN) */
export interface AssetAccess {
  /** 팀이 없으면 NOT_IN_TEAM */
  member(user: UserRecord): TeamMembership;
  /** 자산 관리자가 아니면 FORBIDDEN */
  manager(user: UserRecord): TeamMembership;
}

export const ASSET_MANAGER_ONLY = '자산 관리자만 할 수 있습니다.';

export function createAssetAccess(): AssetAccess {
  const member = (user: UserRecord): TeamMembership => {
    if (!user.membership) throw new AppError('NOT_IN_TEAM');
    return user.membership;
  };

  return {
    member,
    manager(user) {
      const membership = member(user);
      if (!membership.assetManager) throw new AppError('FORBIDDEN', ASSET_MANAGER_ONLY);
      return membership;
    },
  };
}
