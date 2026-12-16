import { useEffect, useState } from 'react';
import { DEFAULT_PET_ZOOMS, normalizePetZooms, type PetZooms } from '../../common/pet-zoom';

/**
 * 캐릭터와 메뉴의 크기 단계. 단축키(Ctrl/Cmd + '-' / '=' / '0', 메뉴는 Alt/Option을 더해서)는 메인 프로세스가 받아
 * 단계를 정하고 기억하며, 여기서는 따라간다. 물을 수 없으면 처음 크기로 둔다.
 */
export function usePetZoom(): PetZooms {
  const [zooms, setZooms] = useState<PetZooms>(DEFAULT_PET_ZOOMS);

  useEffect(() => {
    let asked = true;
    const unsubscribe = window.deeri.pet.onZoom((next) => {
      // 묻는 사이에 바뀌었으면 늦게 온 답으로 되돌리지 않는다.
      asked = false;
      setZooms(normalizePetZooms(next));
    });
    window.deeri.pet.zoom().then(
      (current) => {
        if (asked) setZooms(normalizePetZooms(current));
      },
      () => undefined,
    );
    return () => {
      asked = false;
      unsubscribe();
    };
  }, []);

  return zooms;
}
