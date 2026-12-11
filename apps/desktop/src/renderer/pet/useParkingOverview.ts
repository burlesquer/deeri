import type { ParkingOverviewDto, UserDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface ParkingOverviewState {
  /** 주차 요약. 팀이 없거나 아직 받지 못했으면 null */
  overview: ParkingOverviewDto | null;
  /** 메뉴를 열 때와 하위 메뉴로 들어갈 때 부른다. 팀이 없으면 묻지 않는다. */
  refresh: () => void;
}

/**
 * 펫 메뉴의 주차 느낌표·잠금·배지에 쓰는 요약. (자산의 useAssetsOverview와 같은 방식)
 * 뒤에서 주기적으로 묻지 않고, 메뉴를 열 때와 무언가 바뀌었다는 방송(parking:changed)을 받을 때만 다시 받는다.
 */
export function useParkingOverview(user: UserDto | null): ParkingOverviewState {
  const [overview, setOverview] = useState<ParkingOverviewDto | null>(null);
  // 주차 관리자가 바뀌면 보이는 메뉴와 잠금이 달라지므로 역할도 범위에 넣는다.
  const scope = user?.team ? `${user.id}:${user.team.id}:${user.team.parkingManager}` : null;
  const latestScope = useRef(scope);
  latestScope.current = scope;

  const refresh = useCallback((): void => {
    const asked = latestScope.current;
    if (!asked) return;
    window.deeri.parking
      .overview()
      .then((result) => {
        // 기다리는 사이 계정이나 팀이 바뀌었으면 버린다. 실패했으면 잠가 두는 쪽이 안전하다.
        if (latestScope.current === asked) setOverview(result.ok ? result.data : null);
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

  useEffect(() => window.deeri.parking.onChanged(refresh), [refresh]);

  return { overview: scope ? overview : null, refresh };
}
