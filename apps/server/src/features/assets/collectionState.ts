import type { AssetConfirmStatus } from '@deeri/shared';
import type { Clock } from '../../lib/clock.js';
import type {
  AssetCollectionRepository,
  CollectionRecord,
  SubmissionRecord,
} from './collectionRepository.js';
import { confirmStatusOf, deadlineOf, isActive } from './status.js';

export interface TargetState {
  submission: SubmissionRecord;
  status: AssetConfirmStatus;
}

/**
 * 가장 최근 취합과 대상 모두의 상태. 취합이 없으면 collection이 null이고 targets는 비어 있다.
 * active: 진행 중인지(기한 전이고 pending인 사람이 있다).
 */
export interface TeamState {
  collection: CollectionRecord | null;
  targets: TargetState[];
  active: boolean;
}

/** 취합 상태를 지금 시각으로 읽는다. deemed는 저장하지 않으므로 읽을 때마다 여기서 정해진다. */
export interface CollectionState {
  team(teamId: string): TeamState;
  /**
   * 진행 중인 취합에서 확인한 사람이 자기 목록을 고쳤을 때 부른다: 확인이 풀리고(pending) 서명이 지워진다.
   * 취합이 끝났거나, 대상이 아니거나, 아직 확인하지 않았으면 아무것도 바꾸지 않는다.
   */
  listChanged(teamId: string, userId: string): void;
}

/** 대상 가운데 한 사람. 취합이 없거나 대상이 아니면 null */
export const targetOf = (state: TeamState, userId: string): TargetState | null =>
  state.targets.find((target) => target.submission.userId === userId) ?? null;

export function createCollectionState(
  collections: Pick<AssetCollectionRepository, 'latest' | 'submissions' | 'unconfirm'>,
  clock: Clock,
): CollectionState {
  const team = (teamId: string): TeamState => {
    const collection = collections.latest(teamId);
    if (!collection) return { collection: null, targets: [], active: false };
    const deadline = deadlineOf(collection);
    const now = clock();
    const targets = collections
      .submissions(collection.id)
      .map((submission) => ({ submission, status: confirmStatusOf(submission.confirmedAt, deadline, now) }));
    return { collection, targets, active: isActive(targets.map((target) => target.status)) };
  };

  return {
    team,

    listChanged(teamId, userId) {
      const state = team(teamId);
      if (!state.collection || !state.active) return;
      if (targetOf(state, userId)?.status !== 'confirmed') return;
      collections.unconfirm(state.collection.id, userId);
    },
  };
}
