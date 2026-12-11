import { useEffect, useRef } from 'react';

/** 숨겨져 있던 패널이 다시 보이거나 앞으로 나올 때마다 부른다. (처음 그려질 때는 부르지 않는다) */
export function usePanelShown(onShown: () => void): void {
  const latest = useRef(onShown);
  latest.current = onShown;

  useEffect(() => {
    const notify = (): void => {
      if (document.visibilityState === 'visible') latest.current();
    };
    document.addEventListener('visibilitychange', notify);
    window.addEventListener('focus', notify);
    return () => {
      document.removeEventListener('visibilitychange', notify);
      window.removeEventListener('focus', notify);
    };
  }, []);
}
