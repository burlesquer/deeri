/**
 * 펫이 화면에 있는지의 상태. 메인 프로세스가 갖고 있고 펫 창은 방송을 받아 따라간다.
 * visible → hiding → hidden → showing → visible
 */
export const PET_PHASES = ['visible', 'hiding', 'hidden', 'showing'] as const;
export type PetPhase = (typeof PET_PHASES)[number];

export interface PetVisibility {
  phase: PetPhase;
  /** 전환이 시작될 때마다 1씩 오른다. 늦게 도착한 "애니메이션 끝" 보고를 가려내는 데 쓴다. */
  seq: number;
}

/** 잠들어 사라지는 데 걸리는 시간. pet.css의 키프레임과 같은 값이어야 한다. */
export const PET_HIDE_MS = 1400;
/** 깨어나 나타나는 데 걸리는 시간 */
export const PET_SHOW_MS = 1000;
/** 움직임 줄이기 설정에서는 짧게 2단계로만 흐려진다. */
export const PET_REDUCED_MS = 240;

export const isTransition = (phase: PetPhase): phase is 'hiding' | 'showing' =>
  phase === 'hiding' || phase === 'showing';

/** 전환 애니메이션의 길이(ms). 전환 중이 아니면 0. */
export function transitionMs(phase: PetPhase, reducedMotion: boolean): number {
  if (!isTransition(phase)) return 0;
  if (reducedMotion) return PET_REDUCED_MS;
  return phase === 'hiding' ? PET_HIDE_MS : PET_SHOW_MS;
}
