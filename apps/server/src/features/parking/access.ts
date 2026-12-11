import { AppError } from '../../lib/errors.js';
import type { TeamMembership, UserRecord } from '../auth/userRepository.js';

export const PARKING_MANAGER_ONLY = '주차 관리자만 할 수 있습니다.';

/** 주차 할인권 접근 규칙. 확인 순서: 팀원(NOT_IN_TEAM) → (계정·승인) 주차 관리자(FORBIDDEN) */

/** 팀이 없으면 NOT_IN_TEAM */
export function memberOf(user: UserRecord): TeamMembership {
  if (!user.membership) throw new AppError('NOT_IN_TEAM');
  return user.membership;
}

/** 주차 관리자가 아니면 FORBIDDEN */
export function managerOf(user: UserRecord): TeamMembership {
  const membership = memberOf(user);
  if (!membership.parkingManager) throw new AppError('FORBIDDEN', PARKING_MANAGER_ONLY);
  return membership;
}

export const toIso = (ms: number): string => new Date(ms).toISOString();
