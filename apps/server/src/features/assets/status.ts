import { ASSET_LIMITS, type AssetConfirmStatus } from '@deeri/shared';

const HOUR_MS = 60 * 60 * 1000;
/** 취합 알림을 보낸 뒤 확인(서명)할 수 있는 시간 */
export const CONFIRM_WINDOW_MS = ASSET_LIMITS.submitWindowHours * HOUR_MS;

/** 확인 기한. 이 시각부터는 확인하지 않은 사람도 확인한 것으로 본다. */
export function deadlineOf(collection: { requestedAt: number }): number {
  return collection.requestedAt + CONFIRM_WINDOW_MS;
}

/**
 * 취합에서 한 사람의 상태. 따로 저장하지 않고 시각으로 정한다(기한이 지나는 순간 바뀐다).
 * 서명해 확인했으면 confirmed, 확인하지 않았고 기한 전이면 pending, 기한이 지났으면 deemed(확인 간주).
 */
export function confirmStatusOf(confirmedAt: number | null, deadline: number, now: number): AssetConfirmStatus {
  if (confirmedAt !== null) return 'confirmed';
  return now < deadline ? 'pending' : 'deemed';
}

/**
 * 취합이 진행 중인지: 기한 전이고 아직 확인하지 않은 사람이 있다.
 * pending은 기한 전에만 나오는 상태이므로 pending인 사람이 있는지만 보면 된다.
 * 진행 중이 아니면 새 취합 알림을 보낼 수 있고 관리대장도 내려받을 수 있다.
 */
export const isActive = (statuses: readonly AssetConfirmStatus[]): boolean => statuses.includes('pending');
