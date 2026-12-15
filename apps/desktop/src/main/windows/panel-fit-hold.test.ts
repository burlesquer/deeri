import { describe, expect, it } from 'vitest';
import { NO_FIT_HOLD, reduceFitHold, type FitHold, type FitHoldEvent } from './panel-fit-hold';

const DRAG_START: FitHoldEvent = { type: 'drag-start' };
const DRAG_END: FitHoldEvent = { type: 'drag-end' };
const fit = (height: number): FitHoldEvent => ({ type: 'fit', height });

const run = (start: FitHold, events: readonly FitHoldEvent[]): FitHold =>
  events.reduce((state, event) => reduceFitHold(state, event).state, start);

describe('reduceFitHold', () => {
  it('fits right away while the window is not being dragged', () => {
    const step = reduceFitHold(NO_FIT_HOLD, fit(438));

    expect(step.apply).toBe(438);
    expect(step.state).toBe(NO_FIT_HOLD);
  });

  it('holds a fit that arrives during a drag instead of applying it', () => {
    const dragging = run(NO_FIT_HOLD, [DRAG_START]);

    const step = reduceFitHold(dragging, fit(431));

    expect(step.apply).toBeNull();
    expect(step.state).toEqual({ dragging: true, pending: 431 });
  });

  it('applies only the latest held height when the drag ends', () => {
    const held = run(NO_FIT_HOLD, [DRAG_START, fit(431), DRAG_START, fit(438)]);

    const step = reduceFitHold(held, DRAG_END);

    expect(step.apply).toBe(438);
    expect(step.state).toEqual(NO_FIT_HOLD);
  });

  it('applies nothing when a drag ends with no fit held', () => {
    const step = reduceFitHold(run(NO_FIT_HOLD, [DRAG_START]), DRAG_END);

    expect(step.apply).toBeNull();
    expect(step.state).toEqual(NO_FIT_HOLD);
  });

  it('fits right away again once the drag is over', () => {
    const after = run(NO_FIT_HOLD, [DRAG_START, fit(431), DRAG_END]);

    expect(reduceFitHold(after, fit(500)).apply).toBe(500);
  });

  it('keeps the same state object for the repeated drag-start a single drag sends', () => {
    const dragging = run(NO_FIT_HOLD, [DRAG_START, fit(431)]);

    expect(reduceFitHold(dragging, DRAG_START).state).toBe(dragging);
  });

  it('ignores a drag end that comes without a drag', () => {
    const step = reduceFitHold(NO_FIT_HOLD, DRAG_END);

    expect(step.apply).toBeNull();
    expect(step.state).toBe(NO_FIT_HOLD);
  });
});
