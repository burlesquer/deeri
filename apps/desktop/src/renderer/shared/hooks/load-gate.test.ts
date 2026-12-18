import { describe, expect, it } from 'vitest';
import { createLoadGate } from './load-gate';

describe('createLoadGate', () => {
  it('lets a response through while nothing has changed since it was asked', () => {
    const gate = createLoadGate();
    expect(gate.ask('week-1')('week-1')).toBe(true);
  });

  it('drops a response for another key', () => {
    const gate = createLoadGate();
    expect(gate.ask('week-1')('week-2')).toBe(false);
  });

  it('drops a load that was on its way when a saved value was put in', () => {
    const gate = createLoadGate();
    const late = gate.ask('week-1');
    gate.supersede();
    expect(late('week-1')).toBe(false);
    expect(gate.ask('week-1')('week-1')).toBe(true);
  });
});
