import { useCallback, useEffect, useReducer, useRef } from 'react';
import {
  bubbleTimer,
  HIDDEN_BUBBLE,
  isBubbleContextChanged,
  reduceBubble,
  type BubbleContext,
  type BubbleState,
} from './bubble-state';
import type { LockReason } from './lock-reason';

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface SpeechBubble {
  state: BubbleState;
  say(itemId: string, reason: LockReason): void;
  /** 패널이 시킨 말을 한다. */
  tell(text: string): void;
  dismiss(): void;
}

/**
 * 말풍선의 상태와 타이머. 규칙은 bubble-state.ts에 있고, 여기서는 타이머를 걸고 둘레의 변화를 지켜볼 뿐이다.
 * 메뉴가 닫히거나 단계가 바뀌거나 펫이 숨기 시작하면(context가 달라지면) 말풍선을 거둔다.
 */
export function useSpeechBubble(context: BubbleContext): SpeechBubble {
  const [state, dispatch] = useReducer(reduceBubble, HIDDEN_BUBBLE);

  // 보여 주는 시간과 퇴장 시간은 타이머로 잰다. 말이 바뀌면(seq) 처음부터 다시 잰다.
  useEffect(() => {
    const timer = bubbleTimer(state, prefersReducedMotion());
    if (!timer) return;
    const id = window.setTimeout(() => dispatch(timer.event), timer.ms);
    return () => window.clearTimeout(id);
  }, [state]);

  const { open, level, awake } = context;
  const before = useRef<BubbleContext>({ open, level, awake });
  useEffect(() => {
    const after: BubbleContext = { open, level, awake };
    if (isBubbleContextChanged(before.current, after)) dispatch({ type: 'dismiss' });
    before.current = after;
  }, [open, level, awake]);

  const say = useCallback((itemId: string, reason: LockReason) => dispatch({ type: 'say', itemId, reason }), []);
  const tell = useCallback((text: string) => dispatch({ type: 'tell', text }), []);
  const dismiss = useCallback(() => dispatch({ type: 'dismiss' }), []);

  // 패널의 꺼진 버튼을 누르면 그 까닭이 온다. 펫이 숨어 있으면 말하지 않는다.
  useEffect(() => window.deeri.pet.onTold((text) => awake && tell(text)), [awake, tell]);

  return { state, say, tell, dismiss };
}
