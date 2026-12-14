import type { SupportOverviewDto, UserDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface SupportOverviewState {
  /** 안 읽은 공지와 새 답글의 수. 아직 받지 못했으면 null */
  overview: SupportOverviewDto | null;
  /** 메뉴를 열 때 부른다. */
  refresh: () => void;
}

/**
 * 펫 메뉴의 「내 정보」 느낌표에 쓰는 요약. (useTeamSpaceOverview와 같은 방식. 팀이 없어도 받는다.)
 * 뒤에서 주기적으로 묻지 않고, 메뉴를 열 때와 무언가 바뀌었다는 방송(support:changed)을 받을 때만 다시 받는다.
 * 패널의 내 정보 화면도 이 훅으로 앱 정보 탭의 느낌표를 그린다.
 */
export function useSupportOverview(user: UserDto | null): SupportOverviewState {
  const [overview, setOverview] = useState<SupportOverviewDto | null>(null);
  const scope = user?.id ?? null;
  const latestScope = useRef(scope);
  latestScope.current = scope;

  const refresh = useCallback((): void => {
    const asked = latestScope.current;
    if (!asked) return;
    window.deeri.support
      .overview()
      .then((result) => {
        // 기다리는 사이 계정이 바뀌었으면 버린다. 실패하면 이전 값을 지운다: 느낌표는 다음에 받을 때 다시 붙는다.
        if (latestScope.current === asked) setOverview(result.ok ? result.data : null);
      })
      .catch(() => {
        if (latestScope.current === asked) setOverview(null);
      });
  }, []);

  // 계정이 바뀌면 남의 요약을 들고 있지 않는다.
  useEffect(() => {
    setOverview(null);
    if (scope) refresh();
  }, [scope, refresh]);

  useEffect(() => window.deeri.support.onChanged(refresh), [refresh]);

  return { overview: scope ? overview : null, refresh };
}
