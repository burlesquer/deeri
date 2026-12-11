import { useEffect, useRef, useState } from 'react';

const isVisible = (): boolean => document.visibilityState === 'visible';

/** 패널이 지금 보이는지. 숨기거나 닫으면 false가 된다. */
export function usePanelVisible(): boolean {
  const [visible, setVisible] = useState(isVisible);

  useEffect(() => {
    const update = (): void => setVisible(isVisible());
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  return visible;
}

/**
 * 숨겨졌던(닫혔던) 패널이 다시 보일 때만 부른다.
 * usePanelShown과 달리 창이 앞으로 나오기만 한 경우(초점)에는 부르지 않는다.
 */
export function usePanelReopened(onReopened: () => void): void {
  const latest = useRef(onReopened);
  latest.current = onReopened;

  useEffect(() => {
    const notify = (): void => {
      if (isVisible()) latest.current();
    };
    document.addEventListener('visibilitychange', notify);
    return () => document.removeEventListener('visibilitychange', notify);
  }, []);
}

/** 패널이 숨겨질 때 부른다. */
export function usePanelHidden(onHidden: () => void): void {
  const latest = useRef(onHidden);
  latest.current = onHidden;

  useEffect(() => {
    const notify = (): void => {
      if (!isVisible()) latest.current();
    };
    document.addEventListener('visibilitychange', notify);
    return () => document.removeEventListener('visibilitychange', notify);
  }, []);
}

/** 패널이 보이고 enabled인 동안에만 ms마다 부른다. 숨기면 멈추고, 다시 보이면 이어서 돈다. */
export function useVisibleInterval(callback: () => void, ms: number, enabled: boolean = true): void {
  const visible = usePanelVisible();
  const latest = useRef(callback);
  latest.current = callback;

  useEffect(() => {
    if (!visible || !enabled) return;
    const timer = window.setInterval(() => latest.current(), ms);
    return () => window.clearInterval(timer);
  }, [visible, enabled, ms]);
}
