import { describe, expect, it } from 'vitest';
import { TEAM_SPACE_ROUTES } from './routes';
import { NEEDS_TEAM_FOR_SPACE_NOTICE, resolveTeamSpaceRoute, teamSpaceErrorFallback } from './team-space-access';

const TO_TEAM = { route: 'team', notice: NEEDS_TEAM_FOR_SPACE_NOTICE };

describe('resolveTeamSpaceRoute', () => {
  it('lists the board and the schedule as the team space screens', () => {
    expect(TEAM_SPACE_ROUTES).toEqual(['team-board', 'team-schedule']);
  });

  it('leaves other screens alone, including the member screen itself', () => {
    expect(resolveTeamSpaceRoute('team', false)).toEqual({ route: 'team', notice: null });
    expect(resolveTeamSpaceRoute('profile', false)).toEqual({ route: 'profile', notice: null });
    expect(resolveTeamSpaceRoute('assets-status', false)).toEqual({ route: 'assets-status', notice: null });
  });

  it('sends a team-less user to the member screen with a notice', () => {
    for (const route of TEAM_SPACE_ROUTES) expect(resolveTeamSpaceRoute(route, false)).toEqual(TO_TEAM);
  });

  it('opens the board and the schedule for a team member', () => {
    for (const route of TEAM_SPACE_ROUTES) expect(resolveTeamSpaceRoute(route, true)).toEqual({ route, notice: null });
  });

  it('names the member screen in the notice with the formal tone', () => {
    expect(NEEDS_TEAM_FOR_SPACE_NOTICE).toBe('팀에 들어가야 게시판과 일정을 쓸 수 있습니다.');
  });
});

describe('teamSpaceErrorFallback', () => {
  it('goes to the member screen when the server says the user has no team', () => {
    expect(teamSpaceErrorFallback('NOT_IN_TEAM')).toEqual(TO_TEAM);
  });

  it('stays put for other errors, which the screen shows as they are', () => {
    expect(teamSpaceErrorFallback('BOARD_POST_NOT_FOUND')).toBeNull();
    expect(teamSpaceErrorFallback('SCHEDULE_NOT_FOUND')).toBeNull();
    expect(teamSpaceErrorFallback('FORBIDDEN')).toBeNull();
    expect(teamSpaceErrorFallback('NETWORK')).toBeNull();
  });
});
