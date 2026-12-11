import { useEffect, useState } from 'react';
import type { BubbleSide } from '../../common/pet-layout';

const DEFAULT_SIDE: BubbleSide = 'right';

/**
 * 말풍선이 캐릭터의 어느 쪽에 뜰지. 창과 화면의 자리를 아는 메인 프로세스가 정하고, 여기서는 따라간다.
 * 펫이 (다시) 나타날 때 묻고, 끌어다 놓거나 화면 구성이 바뀌면 메인이 알려 준다.
 */
export function useBubbleSide(awake: boolean): BubbleSide {
  const [side, setSide] = useState<BubbleSide>(DEFAULT_SIDE);

  useEffect(() => window.deeri.pet.onBubbleSide(setSide), []);

  useEffect(() => {
    if (!awake) return;
    let active = true;
    // 물을 수 없으면 지금 쪽을 그대로 둔다.
    window.deeri.pet.bubbleSide().then(
      (next) => {
        if (active) setSide(next);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [awake]);

  return side;
}
