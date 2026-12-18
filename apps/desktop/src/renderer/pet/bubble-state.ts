import type { LockReason } from './lock-reason';
import type { MenuLevel } from './menu-items';

/**
 * 말풍선의 상태. (순수 계산)
 * hidden → showing → leaving → hidden. 퇴장 애니메이션이 끝날 때까지는 leaving으로 화면에 남아 있다.
 * seq는 말할 때마다 1씩 오른다: 등장 애니메이션을 다시 틀고, 늦게 온 옛 타이머를 가려내는 데 쓴다.
 */
export type BubbleState =
  | { phase: 'hidden'; seq: number }
  | ({ phase: 'showing' | 'leaving'; seq: number } & BubbleSaying);

/** 하는 말: 잠긴 칩의 이유이거나, 패널이 시킨 말(꺼진 버튼의 까닭)이다. 패널이 시킨 말에는 표시할 칩이 없다. */
export type BubbleSaying = { itemId: string; reason: LockReason } | { itemId: null; text: string };

export type BubbleEvent =
  /** 잠긴 칩을 눌렀다: 바로 그 이유를 말한다. 이미 말하는 중이면 내용을 바꾸고 처음부터 다시 센다. */
  | { type: 'say'; itemId: string; reason: LockReason }
  /** 패널의 꺼진 버튼을 눌렀다: 패널이 준 까닭을 말한다. */
  | { type: 'tell'; text: string }
  /** 보여 줄 시간이 다 됐다. */
  | { type: 'timeout'; seq: number }
  /** 바로 거둔다: 메뉴가 닫혔다, 단계가 바뀌었다, 열린 칩을 골랐다, 펫이 숨거나 끌린다, Esc, 말풍선을 눌렀다. */
  | { type: 'dismiss' }
  /** 퇴장 애니메이션이 끝났다. */
  | { type: 'left'; seq: number };

export const HIDDEN_BUBBLE: BubbleState = { phase: 'hidden', seq: 0 };

/** 말풍선이 떠 있는 시간 */
export const BUBBLE_SHOW_MS = 4000;
/** 등장·퇴장 애니메이션의 길이. pet.css의 pet-bubble-in / pet-bubble-out과 같은 값이어야 한다. */
export const BUBBLE_ENTER_MS = 240;
export const BUBBLE_LEAVE_MS = 200;

export function reduceBubble(state: BubbleState, event: BubbleEvent): BubbleState {
  switch (event.type) {
    case 'say':
      // 떠나는 중이었어도 퇴장을 그만두고 새로 말한다.
      return { phase: 'showing', seq: state.seq + 1, itemId: event.itemId, reason: event.reason };
    case 'tell':
      return { phase: 'showing', seq: state.seq + 1, itemId: null, text: event.text };
    case 'timeout':
      return state.phase === 'showing' && event.seq === state.seq ? { ...state, phase: 'leaving' } : state;
    case 'dismiss':
      return state.phase === 'showing' ? { ...state, phase: 'leaving' } : state;
    case 'left':
      return state.phase === 'leaving' && event.seq === state.seq ? { phase: 'hidden', seq: state.seq } : state;
  }
}

export interface BubbleTimer {
  ms: number;
  event: BubbleEvent;
}

/**
 * 지금 상태에서 기다릴 타이머. 없으면 null.
 * 퇴장이 끝났는지는 animationend가 아니라 이 타이머로 안다: 움직임 줄이기 설정에서는 애니메이션이 아예 없어서
 * animationend가 오지 않는다. 그때는 기다리지 않고 바로 지운다.
 */
export function bubbleTimer(state: BubbleState, reducedMotion: boolean): BubbleTimer | null {
  if (state.phase === 'showing') return { ms: BUBBLE_SHOW_MS, event: { type: 'timeout', seq: state.seq } };
  if (state.phase === 'leaving') {
    return { ms: reducedMotion ? 0 : BUBBLE_LEAVE_MS, event: { type: 'left', seq: state.seq } };
  }
  return null;
}

/** 노란 테두리로 표시할 칩: 말풍선이 그 칩 때문에 떠 있는 동안만 */
export const askedItemId = (state: BubbleState): string | null => (state.phase === 'showing' ? state.itemId : null);

/** 말풍선 둘레의 사정. 이 중 하나라도 바뀌면 말풍선을 거둔다. */
export interface BubbleContext {
  /** 메뉴가 열려 있는지 */
  open: boolean;
  level: MenuLevel;
  /** 펫이 깨어 있는지 (숨는 중이면 false) */
  awake: boolean;
}

export const isBubbleContextChanged = (before: BubbleContext, after: BubbleContext): boolean =>
  before.open !== after.open || before.level !== after.level || before.awake !== after.awake;
