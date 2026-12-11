import type { TeamSpaceOverviewDto, UserDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface TeamSpaceOverviewState {
  /** 팀 게시판·일정 요약. 팀이 없거나 아직 받지 못했으면 null */
  overview: TeamSpaceOverviewDto | null;
  /** 메뉴를 열 때와 팀 하위 메뉴로 들어갈 때 부른다. 팀이 없으면 묻지 않는다. */
  refresh: () => void;
}

/**
 * 펫 메뉴의 팀·게시판·일정 느낌표에 쓰는 요약. (팀 자산의 useAssetsOverview와 같은 방식)
 * 뒤에서 주기적으로 묻지 않고, 메뉴를 열 때와 무언가 바뀌었다는 방송(team-space:changed)을 받을 때만 다시 받는다.
 */
export function useTeamSpaceOverview(user: UserDto | null): TeamSpaceOverviewState {
  const [overview, setOverview] = useState<TeamSpaceOverviewDto | null>(null);
  const scope = user?.team ? `${user.id}:${user.team.id}` : null;
  const latestScope = useRef(scope);
  latestScope.current = scope;

  const refresh = useCallback((): void => {
    const asked = latestScope.current;
    if (!asked) return;
    window.deeri.teamSpace
      .overview()
      .then((result) => {
        // 기다리는 사이 계정이나 팀이 바뀌었으면 버린다.
        if (latestScope.current !== asked) return;
        // 실패하면 이전 값을 지운다: 느낌표는 다음에 받을 때 다시 붙는다.
        setOverview(result.ok ? result.data : null);
      })
      .catch(() => {
        if (latestScope.current === asked) setOverview(null);
      });
  }, []);

  // 계정이나 팀이 바뀌면 남의 요약을 들고 있지 않는다.
  useEffect(() => {
    setOverview(null);
    if (scope) refresh();
  }, [scope, refresh]);

  useEffect(() => window.deeri.teamSpace.onChanged(refresh), [refresh]);

  return { overview: scope ? overview : null, refresh };
}
