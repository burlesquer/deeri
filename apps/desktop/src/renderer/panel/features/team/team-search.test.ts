import type { TeamSearchResult } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { INITIAL_TEAM_SEARCH, pickedTeam, teamSearchReducer, type TeamSearchState } from './team-search';

const page = (pageNo: number, ids: string[], pageCount = 2): TeamSearchResult => ({
  items: ids.map((id) => ({ id, department: '보안연구소', name: `팀 ${id}`, maskedCode: 'K5****', memberCount: 3 })),
  total: 8,
  page: pageNo,
  pageSize: 6,
  pageCount,
});
const loaded = (query: string, result: TeamSearchResult, from: TeamSearchState = INITIAL_TEAM_SEARCH) =>
  teamSearchReducer(from, { type: 'loaded', query, result });

describe('teamSearchReducer', () => {
  it('starts with nothing searched and nothing picked', () => {
    expect(INITIAL_TEAM_SEARCH).toEqual({ query: null, result: null, pickedId: null });
    expect(pickedTeam(INITIAL_TEAM_SEARCH)).toBeNull();
  });

  it('keeps the server page as given', () => {
    const state = loaded('디자인', page(1, ['a', 'b']));

    expect(state.query).toBe('디자인');
    expect(state.result?.items.map((team) => team.id)).toEqual(['a', 'b']);
  });

  it('picks a team that is on the visible page', () => {
    const state = teamSearchReducer(loaded('디자인', page(1, ['a', 'b'])), { type: 'pick', id: 'b' });

    expect(pickedTeam(state)?.name).toBe('팀 b');
  });

  it('refuses to pick a team that is not on the visible page', () => {
    const before = loaded('디자인', page(1, ['a', 'b']));

    expect(teamSearchReducer(before, { type: 'pick', id: 'zzz' })).toBe(before);
    expect(teamSearchReducer(INITIAL_TEAM_SEARCH, { type: 'pick', id: 'a' })).toBe(INITIAL_TEAM_SEARCH);
  });

  it('drops the pick when the page changes', () => {
    const picked = teamSearchReducer(loaded('디자인', page(1, ['a', 'b'])), { type: 'pick', id: 'a' });

    const next = loaded('디자인', page(2, ['c']), picked);

    expect(next.pickedId).toBeNull();
    expect(next.result?.page).toBe(2);
  });

  it('drops the pick when the query changes, even if the same team comes back', () => {
    const picked = teamSearchReducer(loaded('디자인', page(1, ['a', 'b'])), { type: 'pick', id: 'a' });

    expect(loaded('디자', page(1, ['a']), picked).pickedId).toBeNull();
  });

  it('clears the pick on request and leaves an unpicked state untouched', () => {
    const base = loaded('디자인', page(1, ['a']));
    const picked = teamSearchReducer(base, { type: 'pick', id: 'a' });

    expect(teamSearchReducer(picked, { type: 'clear-pick' }).pickedId).toBeNull();
    expect(teamSearchReducer(base, { type: 'clear-pick' })).toBe(base);
  });

  it('does not mutate the previous state', () => {
    const base = loaded('디자인', page(1, ['a']));
    const snapshot = structuredClone(base);

    teamSearchReducer(base, { type: 'pick', id: 'a' });

    expect(base).toEqual(snapshot);
  });
});
