import { useEffect, useState } from 'react';
import { isTransition, transitionMs, type PetVisibility } from '../../common/pet-visibility';

/** 메인에서 첫 상태를 받기 전: 투명한 채로 기다린다. */
const BEFORE_SYNC: PetVisibility = { phase: 'hidden', seq: 0 };
/** 메인에 물을 수 없을 때는 그냥 보이게 둔다. */
const UNSYNCED: PetVisibility = { phase: 'visible', seq: 0 };

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 펫이 보이는지는 메인 프로세스가 정하고, 여기서는 그 상태를 따라 애니메이션을 틀 뿐이다.
 * 전환 애니메이션이 끝나면 메인에 알리고, 메인이 다음 상태를 방송한다.
 */
export function usePetVisibility(): PetVisibility {
  const [visibility, setVisibility] = useState<PetVisibility>(BEFORE_SYNC);

  useEffect(() => {
    let active = true;
    // 늦게 도착한 옛 상태가 새 상태를 덮지 않게 한다.
    const apply = (next: PetVisibility): void => {
      if (active) setVisibility((current) => (next.seq >= current.seq ? next : current));
    };
    const unsubscribe = window.deeri.pet.onVisibility(apply);
    window.deeri.pet.ready().then(apply, () => apply(UNSYNCED));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!isTransition(visibility.phase)) return;
    const timer = window.setTimeout(
      () => window.deeri.pet.animationDone(visibility.seq),
      transitionMs(visibility.phase, prefersReducedMotion()),
    );
    return () => window.clearTimeout(timer);
  }, [visibility]);

  return visibility;
}
