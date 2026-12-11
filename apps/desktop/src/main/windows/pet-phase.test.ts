import { describe, expect, it } from 'vitest';
import { PET_HIDE_MS, PET_SHOW_MS, transitionMs, type PetVisibility } from '../../common/pet-visibility';
import { fallbackMs, INITIAL_PET_VISIBILITY, reducePet, trayView, type PetEvent } from './pet-phase';

const at = (phase: PetVisibility['phase'], seq = 3): PetVisibility => ({ phase, seq });
const SHOW: PetEvent = { type: 'show' };
const HIDE: PetEvent = { type: 'hide' };

const run = (start: PetVisibility, events: readonly PetEvent[]): PetVisibility =>
  events.reduce((state, event) => reducePet(state, event).state, start);
/** 지금 진행 중인 전환을 끝까지 마친 상태 */
const settle = (state: PetVisibility): PetVisibility => reducePet(state, { type: 'done', seq: state.seq }).state;

describe('reducePet', () => {
  it('starts hidden and shows the window when first asked to appear', () => {
    const next = reducePet(INITIAL_PET_VISIBILITY, SHOW);

    expect(next.state).toEqual({ phase: 'showing', seq: 1 });
    expect(next.effects).toEqual(['show-window', 'await-animation']);
  });

  it('walks visible → hiding → hidden → showing → visible, hiding the window only after the animation', () => {
    const hiding = reducePet(at('visible'), HIDE);
    expect(hiding.state).toEqual({ phase: 'hiding', seq: 4 });
    expect(hiding.effects).toEqual(['await-animation']);

    const hidden = reducePet(hiding.state, { type: 'done', seq: 4 });
    expect(hidden.state).toEqual({ phase: 'hidden', seq: 4 });
    expect(hidden.effects).toEqual(['hide-window']);

    const showing = reducePet(hidden.state, SHOW);
    expect(showing.state).toEqual({ phase: 'showing', seq: 5 });

    const visible = reducePet(showing.state, { type: 'done', seq: 5 });
    expect(visible.state).toEqual({ phase: 'visible', seq: 5 });
    expect(visible.effects).toEqual([]);
  });

  it('ignores a repeated request and returns the very same state object', () => {
    for (const [state, event] of [
      [at('visible'), SHOW],
      [at('showing'), SHOW],
      [at('hidden'), HIDE],
      [at('hiding'), HIDE],
    ] as const) {
      const next = reducePet(state, event);

      expect(next.state).toBe(state);
      expect(next.effects).toEqual([]);
    }
  });

  it('turns around when shown while hiding, without re-showing a window that never hid', () => {
    const next = reducePet(at('hiding'), SHOW);

    expect(next.state).toEqual({ phase: 'showing', seq: 4 });
    expect(next.effects).toEqual(['await-animation']);
    expect(settle(next.state).phase).toBe('visible');
  });

  it('turns around when hidden while showing and ends up hidden', () => {
    const next = reducePet(at('showing'), HIDE);

    expect(next.state).toEqual({ phase: 'hiding', seq: 4 });
    expect(reducePet(next.state, { type: 'done', seq: 4 }).effects).toEqual(['hide-window']);
  });

  it('drops a late "done" from a transition that was already replaced', () => {
    const hiding = reducePet(at('visible', 1), HIDE).state; // seq 2
    const showing = reducePet(hiding, SHOW).state; // seq 3

    const stale = reducePet(showing, { type: 'done', seq: 2 });

    expect(stale.state).toBe(showing);
    expect(stale.effects).toEqual([]);
  });

  it('ignores "done" when nothing is in transition', () => {
    expect(reducePet(at('visible'), { type: 'done', seq: 3 }).state).toEqual(at('visible'));
    expect(reducePet(at('hidden'), { type: 'done', seq: 3 }).effects).toEqual([]);
  });

  it('settles in the last requested state however the requests are spammed', () => {
    const spam: PetEvent[] = [HIDE, SHOW, HIDE, HIDE, SHOW, SHOW, HIDE];

    expect(settle(run(at('visible'), spam)).phase).toBe('hidden');
    expect(settle(run(at('visible'), [...spam, SHOW])).phase).toBe('visible');
    expect(settle(run(at('hidden'), [SHOW, HIDE, SHOW])).phase).toBe('visible');
  });

  it('settles correctly even when stale "done" reports are mixed into the spam', () => {
    const state = run(at('visible', 0), [HIDE, { type: 'done', seq: 0 }, SHOW, { type: 'done', seq: 1 }, HIDE]);

    expect(state).toEqual({ phase: 'hiding', seq: 3 });
    expect(settle(state).phase).toBe('hidden');
  });

  it('hides at once, from any phase, when forced', () => {
    for (const phase of ['visible', 'showing', 'hiding'] as const) {
      const next = reducePet(at(phase), { type: 'force-hidden' });

      expect(next.state).toEqual({ phase: 'hidden', seq: 4 });
      expect(next.effects).toEqual(['hide-window']);
    }
    expect(reducePet(at('hidden'), { type: 'force-hidden' }).effects).toEqual([]);
  });

  it('makes the animation report of a forced-away transition stale', () => {
    const forced = reducePet(at('hiding', 7), { type: 'force-hidden' }).state;
    const shown = reducePet(forced, SHOW).state;

    expect(reducePet(shown, { type: 'done', seq: 7 }).state).toBe(shown);
  });
});

describe('timing', () => {
  it('gives each transition its length and nothing otherwise', () => {
    expect(transitionMs('hiding', false)).toBe(PET_HIDE_MS);
    expect(transitionMs('showing', false)).toBe(PET_SHOW_MS);
    expect(transitionMs('visible', false)).toBe(0);
    expect(transitionMs('hidden', true)).toBe(0);
  });

  it('shortens both transitions for reduced motion', () => {
    expect(transitionMs('hiding', true)).toBeLessThan(PET_SHOW_MS);
    expect(transitionMs('showing', true)).toBe(transitionMs('hiding', true));
  });

  it('lets the fallback fire only after the full animation could have played', () => {
    expect(fallbackMs('hiding')).toBeGreaterThan(PET_HIDE_MS);
    expect(fallbackMs('showing')).toBeGreaterThan(PET_SHOW_MS);
    expect(fallbackMs('visible')).toBe(0);
  });
});

describe('trayView', () => {
  it('offers 숨기기 while the pet is on screen or coming back', () => {
    expect(trayView('visible', 'Deeri')).toEqual({ action: 'hide', label: '숨기기', tooltip: 'Deeri' });
    expect(trayView('showing', 'Deeri').action).toBe('hide');
  });

  it('offers 보이기 and says so in the tooltip while hidden or going away', () => {
    expect(trayView('hidden', 'Deeri')).toEqual({ action: 'show', label: '보이기', tooltip: 'Deeri (숨겨짐)' });
    expect(trayView('hiding', 'Deeri').label).toBe('보이기');
  });
});
