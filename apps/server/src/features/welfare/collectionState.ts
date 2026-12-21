import { isActive, memberOf, type CollectionBook, type CollectionView } from '../collections/book.js';
import type { CaptureRecord } from './captureRepository.js';

/** 팀의 복후비 취합. 범위(scope)는 달이다. */
export interface WelfareCollectionState {
  /** 그 달의 회수되지 않은 가장 최근 취합 */
  current(teamId: string, month: string): CollectionView | null;
  /** 팀에서 취합이 진행 중인 달. 여럿이면 가장 최근 달, 없으면 null */
  activeMonth(teamId: string): string | null;
  /** 진행 중이고 내 서명을 기다리는 달 가운데 가장 최근 달 */
  awaitedMonth(teamId: string, userId: string): string | null;
  /** 진행 중이고 내 서명을 기다리는 달 전부, 이른 달부터 */
  awaitedMonths(teamId: string, userId: string): string[];
  /** 이 캡처에 서명한 적이 있는지 (끝난 취합의 서명도 친다) */
  everSigned(capture: CaptureRecord): boolean;
}

export function createWelfareCollectionState(book: Pick<CollectionBook, 'current' | 'list' | 'listOpen'>): WelfareCollectionState {
  const awaitedMonths = (teamId: string, userId: string): string[] =>
    book
      .listOpen(teamId)
      .filter((view) => isActive(view) && memberOf(view, userId)?.status === 'pending')
      .map(({ record }) => record.scope)
      .sort();

  return {
    current: (teamId, month) => book.current(teamId, month),
    activeMonth: (teamId) =>
      book
        .listOpen(teamId)
        .filter(isActive)
        .map(({ record }) => record.scope)
        .sort()
        .at(-1) ?? null,
    awaitedMonths,
    awaitedMonth: (teamId, userId) => awaitedMonths(teamId, userId).at(-1) ?? null,

    everSigned: ({ teamId, userId, month, signedAt }) =>
      signedAt !== null || book.list(teamId, month).some((view) => memberOf(view, userId)?.status === 'signed'),
  };
}
