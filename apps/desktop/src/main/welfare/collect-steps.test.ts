import type { WelfareCollectPlanDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  AUTOSTART_FIRST_RUN_DELAY_MS,
  blocksUntilReverify,
  COLLECT_INTERVAL_MS,
  firstRunDelayMs,
  isRunDue,
  MAX_CAPTURE_MONTHS_PER_RUN,
  MAX_COLLECT_MONTHS_PER_RUN,
  planSteps,
  shouldDropCredentials,
} from './collect-steps';

const plan = (patch: Partial<WelfareCollectPlanDto> = {}): WelfareCollectPlanDto => ({
  blocked: false,
  today: '2026-12-09',
  collectMonths: ['2026-12'],
  backfillMonths: [],
  captureMonths: [],
  knownApprovalNos: {},
  ...patch,
});

describe('planSteps', () => {
  it('does nothing for a blocked account, whatever else the plan says', () => {
    expect(planSteps(plan({ blocked: true, captureMonths: ['2026-11'] }))).toEqual([]);
  });

  it('collects every month in order first, then captures', () => {
    const steps = planSteps(
      plan({
        collectMonths: ['2026-11', '2026-12'],
        captureMonths: ['2026-11'],
        knownApprovalNos: { '2026-12': ['1111', '2222'] },
      }),
    );

    expect(steps).toEqual([
      { kind: 'collect', month: '2026-11', knownApprovalNos: [] },
      { kind: 'collect', month: '2026-12', knownApprovalNos: ['1111', '2222'] },
      { kind: 'capture', month: '2026-11' },
    ]);
  });

  it('has nothing to do for an empty plan', () => {
    expect(planSteps(plan({ collectMonths: [] }))).toEqual([]);
  });

  it('never logs in twice for a repeated month', () => {
    const steps = planSteps(plan({ collectMonths: ['2026-12', '2026-12'], captureMonths: ['2026-11', '2026-11'] }));

    expect(steps.map((step) => `${step.kind}:${step.month}`)).toEqual(['collect:2026-12', 'capture:2026-11']);
  });

  it('skips captures the server already refused', () => {
    const steps = planSteps(plan({ captureMonths: ['2026-10', '2026-11'] }), new Set(['2026-10']));

    expect(steps.filter((step) => step.kind === 'capture')).toEqual([{ kind: 'capture', month: '2026-11' }]);
  });

  it('caps the number of logins of one run', () => {
    const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];
    const steps = planSteps(plan({ collectMonths: months, captureMonths: months }));

    expect(steps.filter((step) => step.kind === 'collect')).toHaveLength(MAX_COLLECT_MONTHS_PER_RUN);
    expect(steps.filter((step) => step.kind === 'capture')).toHaveLength(MAX_CAPTURE_MONTHS_PER_RUN);
  });
});

describe('isRunDue', () => {
  const T0 = 1_800_000_000_000;

  it('runs right away when nothing ran yet', () => {
    expect(isRunDue(null, T0)).toBe(true);
  });

  it('waits a full hour between runs', () => {
    expect(isRunDue(T0, T0 + COLLECT_INTERVAL_MS - 1)).toBe(false);
    expect(isRunDue(T0, T0 + COLLECT_INTERVAL_MS)).toBe(true);
  });

  it('catches up after a long sleep and after the clock moved backwards', () => {
    expect(isRunDue(T0, T0 + 9 * COLLECT_INTERVAL_MS)).toBe(true);
    expect(isRunDue(T0, T0 - 1)).toBe(true);
  });
});

describe('firstRunDelayMs', () => {
  it('delays the first run only for a launch at computer start', () => {
    expect(firstRunDelayMs(false)).toBe(0);
    expect(firstRunDelayMs(true)).toBe(AUTOSTART_FIRST_RUN_DELAY_MS);
    expect(AUTOSTART_FIRST_RUN_DELAY_MS).toBeGreaterThanOrEqual(60_000);
    expect(AUTOSTART_FIRST_RUN_DELAY_MS).toBeLessThanOrEqual(90_000);
  });
});

describe('blocksUntilReverify', () => {
  it('pauses hourly collection only once the server says the account is blocked', () => {
    expect(blocksUntilReverify({ status: 'blocked' })).toBe(true);
    expect(blocksUntilReverify({ status: 'verified' })).toBe(false);
    expect(blocksUntilReverify({ status: 'none' })).toBe(false);
    expect(blocksUntilReverify(null)).toBe(false);
  });
});

describe('shouldDropCredentials', () => {
  const verified = (cardSuffix: string) => ({
    verified: { cardLoginIdMasked: 'de****', cardSuffix, cardNumberMasked: null, verifiedAt: 'x' },
  });
  const stored = { cardSuffix: '1234', reported: true };

  it('keeps credentials that match the server account', () => {
    expect(shouldDropCredentials(verified('1234'), stored, false)).toBe(false);
  });

  it('drops them when the server account is gone or was re-verified elsewhere with another card', () => {
    expect(shouldDropCredentials({ verified: null }, stored, false)).toBe(true);
    expect(shouldDropCredentials(verified('9999'), stored, false)).toBe(true);
  });

  it('never drops while a verify is running or before the success was reported to the server', () => {
    expect(shouldDropCredentials({ verified: null }, stored, true)).toBe(false);
    expect(shouldDropCredentials({ verified: null }, { ...stored, reported: false }, false)).toBe(false);
  });

  it('has nothing to drop without stored credentials', () => {
    expect(shouldDropCredentials({ verified: null }, null, false)).toBe(false);
  });
});
