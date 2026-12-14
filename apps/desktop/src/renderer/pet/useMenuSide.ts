import { useEffect, useState } from 'react';
import type { MenuSide } from '../../common/pet-layout';

const FALLBACK_SIDE: MenuSide = 'up';

/**
 * 메뉴가 캐릭터의 어느 쪽으로 펼쳐질지. 창과 화면의 자리를 아는 메인 프로세스가 정한다:
 * 위에 자리가 있으면 위, 없으면 아래, 둘 다 모자라면 메뉴가 열려 있는 동안만 창을 비켜 준다.
 * 메뉴를 열 때와 칩 개수가 달라질 때 묻고, 답을 받기 전에는 null이다(그동안은 메뉴를 그리지 않아, 엉뚱한 쪽에 잠깐 보이지 않는다).
 */
export function useMenuSide(open: boolean, chips: number): MenuSide | null {
  const [side, setSide] = useState<MenuSide | null>(null);

  // 끌어다 놓거나 크기를 바꿔 쪽이 달라졌다. 닫힌 메뉴에는 쪽이 없다.
  useEffect(() => window.deeri.pet.onMenuSide((next) => setSide((current) => (current === null ? current : next))), []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    window.deeri.pet.menuOpen(chips).then(
      (result) => {
        // 단계가 바뀌어 다시 묻는 동안에는 지금 쪽을 그대로 둔다. 물을 수 없으면 예전처럼 위로 펼친다.
        if (active) setSide((current) => (result.ok ? result.data : (current ?? FALLBACK_SIDE)));
      },
      () => {
        if (active) setSide((current) => current ?? FALLBACK_SIDE);
      },
    );
    return () => {
      active = false;
    };
  }, [open, chips]);

  useEffect(() => {
    if (open) return;
    setSide(null);
    window.deeri.pet.menuClose();
  }, [open]);

  return side;
}
