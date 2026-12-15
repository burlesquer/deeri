/**
 * 패널 창을 끄는 동안에는 높이 맞추기를 미뤘다가 놓은 뒤에 한다.
 *
 * 배율이 다른 모니터 사이로 끌고 가면 넘어가는 순간 화면 배율이 바뀌어 내용 높이가 달라지고(3px 테두리가 125%에서는 2.4px이 된다),
 * 렌더러가 새 높이를 알려 온다. 그때 바로 창 크기를 바꾸면(setBounds), Windows는 끌기가 끝나는 순간 창을 그 자리로 되돌린다:
 * 모니터 경계에 걸친 자리로 돌아가서 한 번 더 끌어야 했다.
 */
export interface FitHold {
  dragging: boolean;
  /** 끄는 동안 받은 내용 높이 중 가장 나중 것. 없으면 null */
  pending: number | null;
}

export const NO_FIT_HOLD: FitHold = { dragging: false, pending: null };

export type FitHoldEvent =
  /** 사용자가 창을 끌고 있다. 한 번 끄는 동안 여러 번 온다. */
  | { type: 'drag-start' }
  /** 끌기가 끝났다(또는 끄는 중에 창이 숨겨졌다). */
  | { type: 'drag-end' }
  /** 렌더러가 내용 높이를 알려 왔다. */
  | { type: 'fit'; height: number };

export interface FitHoldStep {
  /** 바뀐 것이 없으면 받은 state 객체를 그대로 돌려준다. */
  state: FitHold;
  /** 지금 창에 맞출 내용 높이. 맞출 것이 없으면 null */
  apply: number | null;
}

export function reduceFitHold(state: FitHold, event: FitHoldEvent): FitHoldStep {
  switch (event.type) {
    case 'drag-start':
      return { state: state.dragging ? state : { ...state, dragging: true }, apply: null };
    case 'fit':
      return state.dragging
        ? { state: { ...state, pending: event.height }, apply: null }
        : { state, apply: event.height };
    case 'drag-end':
      return state.dragging ? { state: NO_FIT_HOLD, apply: state.pending } : { state, apply: null };
  }
}
