import { useEffect, useState } from 'react';
import { DEFAULT_PET_ZOOM, normalizePetZoom } from '../../common/pet-zoom';

/**
 * 펫 크기 단계. 단축키(Ctrl/Cmd + '-' / '+' / '0')는 메인 프로세스가 받아 단계를 정하고 기억하며, 여기서는 따라간다.
 * 물을 수 없으면 처음 크기로 둔다.
 */
export function usePetZoom(): number {
  const [zoom, setZoom] = useState(DEFAULT_PET_ZOOM);

  useEffect(() => {
    let asked = true;
    const unsubscribe = window.deeri.pet.onZoom((next) => {
      // 묻는 사이에 바뀌었으면 늦게 온 답으로 되돌리지 않는다.
      asked = false;
      setZoom(normalizePetZoom(next));
    });
    window.deeri.pet.zoom().then(
      (current) => {
        if (asked) setZoom(normalizePetZoom(current));
      },
      () => undefined,
    );
    return () => {
      asked = false;
      unsubscribe();
    };
  }, []);

  return zoom;
}
