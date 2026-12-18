import { useCallback, useEffect, useState } from 'react';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';

/**
 * 지금 시각(ms). 패널이 보이고 enabled인 동안 intervalMs마다 다시 읽고, 패널이 다시 보일 때와 enabled가 켜질 때도 바로 읽는다.
 * 남은 시간처럼 시계에 따라 바뀌는 문구에 쓴다.
 */
export function useNow(intervalMs: number, enabled: boolean = true): number {
  const [now, setNow] = useState(() => Date.now());
  const tick = useCallback(() => setNow(Date.now()), []);
  // 꺼져 있던 동안의 낡은 시각으로 남은 시간을 세지 않게 한다.
  useEffect(() => {
    if (enabled) tick();
  }, [enabled, tick]);
  useVisibleInterval(tick, intervalMs, enabled);
  usePanelShown(tick);
  return now;
}
