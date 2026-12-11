import { useEffect } from 'react';

/**
 * 화면을 덮는 뷰어가 열려 있는 동안의 Esc: 뷰어만 닫고, 패널 전체를 닫는 Esc 처리기가 이어받지 않게 한다.
 * 확인 창이 떠 있을 때(paused)의 Esc는 그 창이 받는다.
 */
export function useViewerEscape(onClose: () => void, paused: boolean): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || paused) return;
      event.preventDefault();
      onClose();
    };
    // 캡처 단계에서 받아 패널의 Esc 처리기보다 항상 먼저 돈다.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [paused, onClose]);
}
