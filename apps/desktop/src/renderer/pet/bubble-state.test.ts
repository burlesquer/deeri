import { describe, expect, it } from 'vitest';
import {
  askedItemId,
  BUBBLE_LEAVE_MS,
  BUBBLE_SHOW_MS,
  bubbleTimer,
  HIDDEN_BUBBLE,
  isBubbleContextChanged,
  reduceBubble,
  type BubbleContext,
  type BubbleEvent,
  type BubbleState,
} from './bubble-state';

const run = (state: BubbleState, ...events: BubbleEvent[]): BubbleState => events.reduce(reduceBubble, state);
const say = (itemId: string, reason: 'no-team' | 'not-verified' | 'blocked' = 'not-verified'): BubbleEvent => ({
  type: 'say',
  itemId,
  reason,
});
const DISMISS: BubbleEvent = { type: 'dismiss' };

describe('reduceBubble', () => {
  it('starts hidden and shows the reason when a locked chip is pressed', () => {
    expect(HIDDEN_BUBBLE).toEqual({ phase: 'hidden', seq: 0 });
    expect(run(HIDDEN_BUBBLE, say('welfare', 'no-team'))).toEqual({
      phase: 'showing',
      seq: 1,
      itemId: 'welfare',
      reason: 'no-team',
    });
  });

  it('replaces the text at once when another locked chip is pressed, with a new sequence number', () => {
    const replaced = run(HIDDEN_BUBBLE, say('welfare-usage'), say('welfare-alarms', 'blocked'));

    expect(replaced).toMatchObject({ phase: 'showing', seq: 2, itemId: 'welfare-alarms', reason: 'blocked' });
  });

  it('restarts when the same chip is pressed again', () => {
    expect(run(HIDDEN_BUBBLE, say('welfare-usage'), say('welfare-usage'))).toMatchObject({ phase: 'showing', seq: 2 });
  });

  it('starts leaving when its time is up, keeping the text for the exit animation', () => {
    const shown = run(HIDDEN_BUBBLE, say('welfare-usage'));

    expect(reduceBubble(shown, { type: 'timeout', seq: shown.seq })).toEqual({ ...shown, phase: 'leaving' });
  });

  it('is removed only after the exit animation ends', () => {
    const leaving = run(HIDDEN_BUBBLE, say('welfare-usage'), DISMISS);

    expect(leaving.phase).toBe('leaving');
    expect(reduceBubble(leaving, { type: 'left', seq: leaving.seq })).toEqual({ phase: 'hidden', seq: leaving.seq });
  });

  it('cancels the exit when a new message comes while leaving', () => {
    const again = run(HIDDEN_BUBBLE, say('welfare-usage'), DISMISS, say('welfare-alarms'));

    expect(again).toMatchObject({ phase: 'showing', seq: 2, itemId: 'welfare-alarms' });
    // 앞선 퇴장의 "끝났다"는 늦게 와도 새 말풍선을 지우지 못한다.
    expect(reduceBubble(again, { type: 'left', seq: 1 })).toBe(again);
  });

  it('ignores a timeout from an earlier message', () => {
    const replaced = run(HIDDEN_BUBBLE, say('welfare-usage'), say('welfare-alarms'));

    expect(reduceBubble(replaced, { type: 'timeout', seq: 1 })).toBe(replaced);
  });

  it('dismisses right away from showing, and does nothing when already leaving or hidden', () => {
    const shown = run(HIDDEN_BUBBLE, say('welfare-usage'));
    const leaving = reduceBubble(shown, DISMISS);

    expect(leaving).toEqual({ ...shown, phase: 'leaving' });
    expect(reduceBubble(leaving, DISMISS)).toBe(leaving);
    expect(reduceBubble(HIDDEN_BUBBLE, DISMISS)).toBe(HIDDEN_BUBBLE);
  });

  it('ignores timeout and left events that do not match the phase', () => {
    const shown = run(HIDDEN_BUBBLE, say('welfare-usage'));

    expect(reduceBubble(shown, { type: 'left', seq: shown.seq })).toBe(shown);
    expect(reduceBubble(HIDDEN_BUBBLE, { type: 'timeout', seq: 0 })).toBe(HIDDEN_BUBBLE);
    expect(reduceBubble(reduceBubble(shown, DISMISS), { type: 'timeout', seq: shown.seq }).phase).toBe('leaving');
  });

  it('never mutates the state it is given', () => {
    const shown = Object.freeze(run(HIDDEN_BUBBLE, say('welfare-usage')));

    expect(() => run(shown, say('welfare-alarms'), DISMISS)).not.toThrow();
  });
});

describe('bubbleTimer', () => {
  const shown = run(HIDDEN_BUBBLE, say('welfare-usage'));
  const leaving = reduceBubble(shown, DISMISS);

  it('shows for four seconds, then leaves', () => {
    expect(BUBBLE_SHOW_MS).toBe(4000);
    expect(bubbleTimer(shown, false)).toEqual({ ms: 4000, event: { type: 'timeout', seq: shown.seq } });
  });

  it('waits for the exit animation before removing', () => {
    expect(BUBBLE_LEAVE_MS).toBe(200);
    expect(bubbleTimer(leaving, false)).toEqual({ ms: 200, event: { type: 'left', seq: leaving.seq } });
  });

  it('removes at once with reduced motion, where there is no exit animation to wait for', () => {
    expect(bubbleTimer(leaving, true)).toEqual({ ms: 0, event: { type: 'left', seq: leaving.seq } });
    expect(bubbleTimer(shown, true)?.ms).toBe(4000);
  });

  it('has nothing to wait for while hidden', () => {
    expect(bubbleTimer(HIDDEN_BUBBLE, false)).toBeNull();
  });

  it('gives each message its own timer, so pressing another chip restarts the four seconds', () => {
    const replaced = reduceBubble(shown, say('welfare-alarms'));

    expect(bubbleTimer(replaced, false)?.event).toEqual({ type: 'timeout', seq: replaced.seq });
    expect(replaced.seq).not.toBe(shown.seq);
  });
});

describe('askedItemId', () => {
  it('marks the pressed chip only while the bubble is showing for it', () => {
    const shown = run(HIDDEN_BUBBLE, say('welfare-usage'));

    expect(askedItemId(shown)).toBe('welfare-usage');
    expect(askedItemId(reduceBubble(shown, DISMISS))).toBeNull();
    expect(askedItemId(HIDDEN_BUBBLE)).toBeNull();
  });
});

describe('isBubbleContextChanged', () => {
  const context: BubbleContext = { open: true, level: 'welfare', awake: true };

  it('keeps the bubble while nothing around it changes', () => {
    expect(isBubbleContextChanged(context, { ...context })).toBe(false);
  });

  it('dismisses when the menu closes', () => {
    expect(isBubbleContextChanged(context, { ...context, open: false })).toBe(true);
  });

  it('dismisses when the menu level changes either way', () => {
    expect(isBubbleContextChanged(context, { ...context, level: 'main' })).toBe(true);
    expect(isBubbleContextChanged({ ...context, level: 'main' }, context)).toBe(true);
  });

  it('dismisses when the pet starts hiding', () => {
    expect(isBubbleContextChanged(context, { ...context, awake: false })).toBe(true);
  });
});

describe('패널이 시킨 말', () => {
  const tell = (text: string): BubbleEvent => ({ type: 'tell', text });

  it('shows the words the panel sent, with no chip to mark', () => {
    const shown = reduceBubble(HIDDEN_BUBBLE, tell('취합이 끝나면\n받을 수 있어요.'));
    expect(shown).toEqual({ phase: 'showing', seq: 1, itemId: null, text: '취합이 끝나면\n받을 수 있어요.' });
    expect(askedItemId(shown)).toBeNull();
  });

  it('replaces what a locked chip was saying, and is dismissed the same way', () => {
    const chip = reduceBubble(HIDDEN_BUBBLE, { type: 'say', itemId: 'welfare', reason: 'no-team' });
    const told = reduceBubble(chip, tell('바꾼 값이 없어요.'));
    expect(told).toMatchObject({ phase: 'showing', seq: 2, itemId: null });
    expect(reduceBubble(told, { type: 'dismiss' })).toMatchObject({ phase: 'leaving', seq: 2 });
  });
});
