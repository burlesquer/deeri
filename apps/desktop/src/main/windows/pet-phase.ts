import {
  PET_HIDE_MS,
  PET_SHOW_MS,
  type PetPhase,
  type PetVisibility,
} from '../../common/pet-visibility';

export type PetEvent =
  | { type: 'show' }
  | { type: 'hide' }
  /** 전환 애니메이션이 끝났다: 펫 창의 보고이거나, 보고가 없을 때의 타이머 */
  | { type: 'done'; seq: number }
  /** 애니메이션 없이 바로 숨긴다 (Alt+F4 등으로 창이 닫히려 할 때) */
  | { type: 'force-hidden' };

export type PetEffect =
  | 'show-window'
  | 'hide-window'
  /** 전환이 시작됐다: 끝났다는 보고를 기다리되, 안 오면 타이머로 끝낸다. */
  | 'await-animation';

export interface PetTransition {
  /** 바뀐 것이 없으면 받은 state 객체를 그대로 돌려준다. */
  state: PetVisibility;
  effects: readonly PetEffect[];
}

/** 앱을 켜면 숨은 상태에서 시작해, 펫 창이 준비되면 나타나는 전환을 탄다. */
export const INITIAL_PET_VISIBILITY: PetVisibility = { phase: 'hidden', seq: 0 };

const NO_EFFECTS: readonly PetEffect[] = [];
const stay = (state: PetVisibility): PetTransition => ({ state, effects: NO_EFFECTS });
const begin = (
  state: PetVisibility,
  phase: 'hiding' | 'showing',
  effects: readonly PetEffect[],
): PetTransition => ({ state: { phase, seq: state.seq + 1 }, effects });

/**
 * 펫 보이기/숨기기 상태 기계. (순수 함수)
 * 전환 중에 반대 요청이 오면 그 자리에서 방향을 바꾸고, 같은 요청은 무시하므로 요청이 쌓이지 않는다.
 */
export function reducePet(state: PetVisibility, event: PetEvent): PetTransition {
  switch (event.type) {
    case 'show':
      if (state.phase === 'hidden') return begin(state, 'showing', ['show-window', 'await-animation']);
      // 사라지는 중이면 창은 아직 떠 있으므로 그대로 다시 나타난다.
      if (state.phase === 'hiding') return begin(state, 'showing', ['await-animation']);
      return stay(state);
    case 'hide':
      if (state.phase === 'visible' || state.phase === 'showing') {
        return begin(state, 'hiding', ['await-animation']);
      }
      return stay(state);
    case 'done':
      // 이미 다른 전환으로 넘어간 뒤에 도착한 보고는 버린다.
      if (event.seq !== state.seq) return stay(state);
      if (state.phase === 'hiding') return { state: { phase: 'hidden', seq: state.seq }, effects: ['hide-window'] };
      if (state.phase === 'showing') return { state: { phase: 'visible', seq: state.seq }, effects: NO_EFFECTS };
      return stay(state);
    case 'force-hidden':
      if (state.phase === 'hidden') return stay(state);
      return { state: { phase: 'hidden', seq: state.seq + 1 }, effects: ['hide-window'] };
  }
}

/** 펫 창이 끝을 알리지 않아도 이 시간이 지나면 메인이 전환을 끝낸다. */
const FALLBACK_MARGIN_MS = 600;
export function fallbackMs(phase: PetPhase): number {
  if (phase === 'hiding') return PET_HIDE_MS + FALLBACK_MARGIN_MS;
  if (phase === 'showing') return PET_SHOW_MS + FALLBACK_MARGIN_MS;
  return 0;
}

/** 숨겨졌거나 숨는 중이면 true: 트레이는 이때 "보이기"를 내놓는다. */
export const isHiddenOrHiding = (phase: PetPhase): boolean => phase === 'hidden' || phase === 'hiding';

export interface TrayView {
  /** 트레이 메뉴 첫 항목이자 왼쪽 클릭이 하는 일 */
  action: 'show' | 'hide';
  label: string;
  tooltip: string;
}

export function trayView(phase: PetPhase, appName: string): TrayView {
  return isHiddenOrHiding(phase)
    ? { action: 'show', label: '보이기', tooltip: `${appName} (숨겨짐)` }
    : { action: 'hide', label: '숨기기', tooltip: appName };
}
