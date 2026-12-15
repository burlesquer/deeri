import { useEffect, useState } from 'react';
import { normalizePetCut } from '../../common/pet-layout';

interface Cut {
  x: number;
  y: number;
}

const NO_CUT: Cut = { x: 0, y: 0 };

/**
 * 창의 왼쪽·위가 잘려 나간 만큼. macOS에서 모니터가 여러 대면 메인 프로세스가 창을 캐릭터가 있는 모니터 안으로 잘라 띄우고
 * (common/pet-layout.ts의 clipPetWindow), 여기서는 그만큼 캐릭터를 당겨 그려 화면의 같은 자리에 있게 한다.
 * 물을 수 없으면 잘리지 않은 것으로 둔다.
 */
export function usePetCut(): Cut {
  const [cut, setCut] = useState(NO_CUT);

  useEffect(() => {
    let asked = true;
    const apply = (value: unknown): void => {
      const next = normalizePetCut(value);
      setCut((current) => (current.x === next.x && current.y === next.y ? current : next));
    };
    const unsubscribe = window.deeri.pet.onCut((next) => {
      // 묻는 사이에 바뀌었으면 늦게 온 답으로 되돌리지 않는다.
      asked = false;
      apply(next);
    });
    window.deeri.pet.cut().then(
      (current) => {
        if (asked) apply(current);
      },
      () => undefined,
    );
    return () => {
      asked = false;
      unsubscribe();
    };
  }, []);

  return cut;
}
