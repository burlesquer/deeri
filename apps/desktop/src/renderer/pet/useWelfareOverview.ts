import type { UserDto, WelfareOverviewDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface WelfareOverviewState {
  /** 복후비 요약. 팀이 없거나 아직 받지 못했으면 null */
  overview: WelfareOverviewDto | null;
  /** 메뉴를 열 때와 하위 메뉴로 들어갈 때 부른다. 팀이 없으면 묻지 않는다. */
  refresh: () => void;
}

/**
 * 펫 메뉴의 느낌표와 잠금에 쓰는 요약. 뒤에서 주기적으로 묻지 않고,
 * 메뉴를 열 때와 다른 창에서 무언가 바뀌었다는 방송(welfare:changed)을 받을 때만 다시 받는다.
 */
export function useWelfareOverview(user: UserDto | null): WelfareOverviewState {
  const [overview, setOverview] = useState<WelfareOverviewDto | null>(null);
  const scope = user?.team ? `${user.id}:${user.team.id}` : null;
  const latestScope = useRef(scope);
  latestScope.current = scope;

  const refresh = useCallback((): void => {
    const asked = latestScope.current;
    if (!asked) return;
    window.deeri.welfare
      .overview()
      .then((result) => {
        // 기다리는 사이 계정이나 팀이 바뀌었으면 버린다.
        if (latestScope.current !== asked) return;
        // 실패했을 때는 이전 값을 지운다: 잠금을 풀 근거가 없으면 잠가 두는 쪽이 안전하다.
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

  useEffect(() => window.deeri.welfare.onChanged(refresh), [refresh]);

  return { overview: scope ? overview : null, refresh };
}
