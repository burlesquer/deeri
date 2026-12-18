import { useEffect } from 'react';

/** 이보다 좁으면 넓은 화면이 아직(또는 다시) 열리지 않은 것이다. 메인이 여는 폭은 1040이다. */
const WIDE_ENOUGH = 900;

/**
 * 이 화면이 떠 있는 동안 패널 창을 넓고 높게 둔다.
 * 패널을 닫았다 열면 메인이 창을 원래 크기로 되돌리므로, 좁아진 것을 보면 다시 넓혀 달라고 한다.
 */
export function useWidePanel(height: number): void {
  useEffect(() => {
    const widen = (): void => window.deeri.panel.setViewer({ height });
    const check = (): void => {
      if (document.visibilityState === 'visible' && window.innerWidth < WIDE_ENOUGH) widen();
    };
    widen();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.deeri.panel.setViewer(false);
    };
  }, [height]);
}
