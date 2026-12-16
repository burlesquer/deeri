import { useEffect, useState } from 'react';
import { DEFAULT_PET_PINS, normalizePetPins, type PetPins } from '../../common/pet-pin';

/**
 * 펫의 무엇을 고정했는지(common/pet-pin.ts). 단축키(Ctrl/Cmd + L, Alt/Option을 더하면 메뉴)는 메인 프로세스가 받아 바꾸고 기억하며,
 * 여기서는 따라간다. 물을 수 없으면 아무것도 고정하지 않은 것으로 둔다.
 */
export function usePetPin(): PetPins {
  const [pins, setPins] = useState<PetPins>(DEFAULT_PET_PINS);

  useEffect(() => {
    let asked = true;
    const unsubscribe = window.deeri.pet.onPins((value) => {
      // 묻는 사이에 바뀌었으면 늦게 온 답으로 되돌리지 않는다.
      asked = false;
      setPins(normalizePetPins(value));
    });
    window.deeri.pet.pins().then(
      (current) => {
        if (asked) setPins(normalizePetPins(current));
      },
      () => undefined,
    );
    return () => {
      asked = false;
      unsubscribe();
    };
  }, []);

  return pins;
}
