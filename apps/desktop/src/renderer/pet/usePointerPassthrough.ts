import { useEffect } from 'react';

const HIT_SELECTOR = '[data-hit]';

/**
 * 투명한 영역은 클릭이 뒤 창으로 통과하게 하고, 캐릭터나 메뉴 칩 위에서만 마우스를 받는다.
 * 창은 기본적으로 마우스를 무시하되(forward: true) 이동 이벤트는 계속 전달받는다.
 */
export function usePointerPassthrough(isLocked: () => boolean, enabled: boolean): void {
  useEffect(() => {
    // 숨겨졌거나 전환 중이면 아무것도 붙잡지 않는다. (메인도 같은 규칙을 따로 지킨다)
    if (!enabled) {
      window.deeri.pet.setInteractive(false);
      return;
    }
    let interactive = false;
    const apply = (next: boolean): void => {
      if (next === interactive) return;
      interactive = next;
      window.deeri.pet.setInteractive(next);
    };
    const onMove = (event: MouseEvent): void => {
      // 끄는 중에는 커서가 캐릭터 밖으로 잠깐 나가도 계속 마우스를 받는다.
      if (isLocked()) return;
      apply(event.target instanceof Element && event.target.closest(HIT_SELECTOR) !== null);
    };
    const onLeave = (): void => {
      if (!isLocked()) apply(false);
    };
    window.addEventListener('mousemove', onMove);
    document.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseleave', onLeave);
    };
  }, [isLocked, enabled]);
}
