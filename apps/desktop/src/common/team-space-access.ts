import type { ClientErrorCode } from './result';
import { isTeamSpaceRoute, type PanelLocation, type PanelRoute } from './routes';

/**
 * 팀 게시판·팀 일정 화면을 누가 열 수 있는지. (순수 규칙)
 * 팀이 있으면 누구나 연다. 팀이 없으면 팀원 화면(팀을 만들거나 들어가는 곳)으로 보낸다.
 * 메인 프로세스(패널을 여는 곳)와 패널의 관문이 이 규칙 하나를 쓴다.
 */
export const NEEDS_TEAM_FOR_SPACE_NOTICE = '팀에 들어가야 게시판과 일정을 쓸 수 있습니다.';

const TEAM_FALLBACK: PanelLocation = { route: 'team', notice: NEEDS_TEAM_FOR_SPACE_NOTICE };

/** 요청한 화면을 실제로 열 화면으로 바꾼다. 팀이 없으면 팀원 화면으로 보낸다. */
export function resolveTeamSpaceRoute(route: PanelRoute, inTeam: boolean): PanelLocation {
  return isTeamSpaceRoute(route) && !inTeam ? TEAM_FALLBACK : { route, notice: null };
}

/** 서버가 팀이 없다고(NOT_IN_TEAM) 돌려줬을 때 가야 할 화면. 그 밖의 오류는 null: 화면에 그대로 보여 준다. */
export function teamSpaceErrorFallback(code: ClientErrorCode): PanelLocation | null {
  return code === 'NOT_IN_TEAM' ? TEAM_FALLBACK : null;
}
