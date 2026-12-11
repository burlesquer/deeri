import type { UserDto } from '@deeri/shared';
import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import type { ClientErrorCode } from '../../../../common/result';
import type { TeamSpaceRoute } from '../../../../common/routes';
import { resolveTeamSpaceRoute, teamSpaceErrorFallback } from '../../../../common/team-space-access';
import type { Navigate } from '../../router';
import { TeamSpaceContext, type TeamSpaceContextValue } from './team-space-context';
import '../team/team.css';
import '../welfare/welfare.css';
import './team-space.css';

export interface TeamSpaceGateProps {
  route: TeamSpaceRoute;
  user: UserDto;
  navigate: Navigate;
  children: ReactNode;
}

/**
 * 팀 게시판·일정 화면의 관문. 메인 프로세스와 같은 규칙(resolveTeamSpaceRoute)을 여기서도 지킨다:
 * 팀이 없으면 팀원 화면으로 보낸다. 화면 안의 요청이 팀이 없다고 실패해도 같은 곳으로 보낸다.
 */
export function TeamSpaceGate({ route, user, navigate, children }: TeamSpaceGateProps) {
  const target = resolveTeamSpaceRoute(route, user.team !== null);
  const redirect = target.route === route ? null : target;
  const redirectRoute = redirect?.route;
  const redirectNotice = redirect?.notice;

  useEffect(() => {
    if (redirectRoute) navigate(redirectRoute, redirectNotice ?? undefined);
  }, [redirectRoute, redirectNotice, navigate]);

  const reportError = useCallback(
    (code: ClientErrorCode): boolean => {
      const fallback = teamSpaceErrorFallback(code);
      if (!fallback) return false;
      navigate(fallback.route, fallback.notice ?? undefined);
      return true;
    },
    [navigate],
  );

  const value = useMemo<TeamSpaceContextValue>(() => ({ reportError }), [reportError]);

  if (redirect) return null;
  return (
    <TeamSpaceContext.Provider value={value}>
      <div className="space-screen">{children}</div>
    </TeamSpaceContext.Provider>
  );
}
