import { describe, expect, it } from 'vitest';
import { NO_MENU_MEMORY, panelHiddenStep, reduceMenuMemory, type MenuMemoryEvent } from './menu-memory';

const run = (...events: MenuMemoryEvent[]) => events.reduce(reduceMenuMemory, NO_MENU_MEMORY);
const READY = { awake: true, dragging: false, open: false };

describe('reduceMenuMemory', () => {
  it('remembers nothing at first', () => {
    expect(NO_MENU_MEMORY).toBeNull();
  });

  it('remembers the level the user was on when a chip opened the panel', () => {
    expect(run({ type: 'panel-chosen', level: 'welfare' })).toBe('welfare');
    expect(run({ type: 'panel-chosen', level: 'main' })).toBe('main');
  });

  it('keeps the newer level when another panel route is opened while the panel is still showing', () => {
    expect(run({ type: 'panel-chosen', level: 'welfare' }, { type: 'panel-chosen', level: 'main' })).toBe('main');
  });

  it.each(['user-toggled', 'escape', 'left', 'asleep'] as const)('forgets when the user moves on (%s)', (type) => {
    expect(run({ type: 'panel-chosen', level: 'welfare' }, { type })).toBeNull();
  });

  it('forgets once the panel has hidden, so a later hide does not reopen the menu again', () => {
    expect(run({ type: 'panel-chosen', level: 'welfare' }, { type: 'panel-hidden' })).toBeNull();
  });
});

describe('panelHiddenStep', () => {
  it('unfolds the menu again at the remembered level', () => {
    expect(panelHiddenStep('welfare', READY)).toEqual({ kind: 'reopen', level: 'welfare' });
    expect(panelHiddenStep('main', READY)).toEqual({ kind: 'reopen', level: 'main' });
  });

  it('reopens the team sub-menu after the board or the schedule closes', () => {
    const memory = run({ type: 'panel-chosen', level: 'team' });

    expect(memory).toBe('team');
    expect(panelHiddenStep(memory, READY)).toEqual({ kind: 'reopen', level: 'team' });
  });

  it('does nothing when the panel was not opened from the menu, or the user moved on since', () => {
    expect(panelHiddenStep(NO_MENU_MEMORY, READY)).toEqual({ kind: 'stay' });
    expect(panelHiddenStep(run({ type: 'panel-chosen', level: 'welfare' }, { type: 'user-toggled' }), READY)).toEqual({
      kind: 'stay',
    });
  });

  it('does not reopen while the pet is hidden or mid-transition', () => {
    expect(panelHiddenStep('welfare', { ...READY, awake: false })).toEqual({ kind: 'stay' });
  });

  it('does not reopen while the user is dragging the pet', () => {
    expect(panelHiddenStep('welfare', { ...READY, dragging: true })).toEqual({ kind: 'stay' });
  });

  it('leaves a menu the user already has open alone', () => {
    expect(panelHiddenStep('welfare', { ...READY, open: true })).toEqual({ kind: 'stay' });
  });
});
