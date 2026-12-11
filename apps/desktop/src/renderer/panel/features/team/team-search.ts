import type { TeamSearchResult, TeamSummaryDto } from '@deeri/shared';

/** 부서명·팀명으로 찾기 화면의 상태: 마지막으로 받은 한 쪽과 그 안에서 고른 팀 */
export interface TeamSearchState {
  /** 결과를 받은 검색어. 아직 찾지 않았으면 null. */
  query: string | null;
  result: TeamSearchResult | null;
  pickedId: string | null;
}

export const INITIAL_TEAM_SEARCH: TeamSearchState = { query: null, result: null, pickedId: null };

export type TeamSearchAction =
  | { type: 'loaded'; query: string; result: TeamSearchResult }
  | { type: 'pick'; id: string }
  | { type: 'clear-pick' };

export function teamSearchReducer(state: TeamSearchState, action: TeamSearchAction): TeamSearchState {
  switch (action.type) {
    case 'loaded':
      // 검색어나 쪽이 바뀌면 고른 팀은 화면에 없으므로 선택을 버린다. (같은 쪽을 다시 받아도 버린다)
      return { query: action.query, result: action.result, pickedId: null };
    case 'pick':
      // 지금 보이는 쪽에 있는 팀만 고를 수 있다.
      return state.result?.items.some((team) => team.id === action.id) ? { ...state, pickedId: action.id } : state;
    case 'clear-pick':
      return state.pickedId === null ? state : { ...state, pickedId: null };
  }
}

export function pickedTeam(state: TeamSearchState): TeamSummaryDto | null {
  return state.result?.items.find((team) => team.id === state.pickedId) ?? null;
}
