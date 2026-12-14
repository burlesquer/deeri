import type { HolidayDto, HolidaysDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { fail, ok, type Result } from '../../common/result';
import { createHolidayService, HOLIDAY_REFRESH_MS, HOLIDAY_RETRY_MS } from './service';
import type { HolidayStore, StoredHolidayYear } from './store';

const OLD: HolidayDto[] = [{ date: '2026-12-25', name: '성탄절' }];
const NEW: HolidayDto[] = [
  { date: '2026-06-03', name: '전국동시지방선거' },
  { date: '2026-12-25', name: '기독탄신일' },
];
const MINUTE = 60_000;

function setup(initial: Record<number, StoredHolidayYear> = {}) {
  const saved = new Map<number, StoredHolidayYear>(Object.entries(initial).map(([year, entry]) => [Number(year), entry]));
  const store: HolidayStore = {
    load: (year) => saved.get(year) ?? null,
    save: (year, days, fetchedAt) => {
      saved.set(year, { fetchedAt, days: [...days] });
      return true;
    },
  };
  const state = { now: 10 * HOLIDAY_REFRESH_MS, answer: ok({ year: 2026, days: NEW }) as Result<HolidaysDto> };
  const calls: number[] = [];
  const changed: number[] = [];
  const logged: unknown[] = [];
  /** 걸어 두면 서버 응답이 풀어 줄 때까지 오지 않는다. */
  let gate: Promise<void> = Promise.resolve();
  const service = createHolidayService({
    store,
    fetchYear: async (year) => {
      calls.push(year);
      await gate;
      return state.answer;
    },
    clock: () => state.now,
    onChanged: (year) => changed.push(year),
    log: (_scope, error) => logged.push(error),
  });
  const hold = (): (() => void) => {
    let release = (): void => undefined;
    gate = new Promise((resolve) => {
      release = resolve;
    });
    return release;
  };
  /** 뒤에서 도는 요청이 끝나기를 기다린다. */
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  };
  return { service, saved, state, calls, changed, logged, hold, settle };
}

describe('holiday cache (main process)', () => {
  it('with nothing cached it waits for the server, stores the list and tells the windows', async () => {
    const { service, saved, state, calls, changed } = setup();

    expect(await service.year(2026)).toEqual(ok({ year: 2026, days: NEW }));

    expect(calls).toEqual([2026]);
    expect(saved.get(2026)).toEqual({ fetchedAt: state.now, days: NEW });
    expect(changed).toEqual([2026]);
  });

  it('with nothing cached and no server it fails and stores nothing', async () => {
    const { service, saved, state, changed } = setup();
    state.answer = fail('NETWORK', 'offline');

    expect(await service.year(2026)).toEqual(fail('NETWORK', 'offline'));
    expect(saved.size).toBe(0);
    expect(changed).toEqual([]);
  });

  it('returns a fresh cached list without asking the server', async () => {
    const { service, state, calls, settle } = setup();
    await service.year(2026);
    state.now += HOLIDAY_REFRESH_MS - MINUTE;

    expect(await service.year(2026)).toEqual(ok({ year: 2026, days: NEW }));
    await settle();

    expect(calls).toEqual([2026]);
  });

  it('returns a stale cached list immediately and refreshes it in the background', async () => {
    const { service, saved, state, calls, changed, hold, settle } = setup({ 2026: { fetchedAt: 0, days: OLD } });
    const release = hold();

    // 서버가 아직 답하지 않았는데도 받아 둔 목록이 바로 온다.
    expect(await service.year(2026)).toEqual(ok({ year: 2026, days: OLD }));
    expect(calls).toEqual([2026]);
    expect(changed).toEqual([]);

    release();
    await settle();

    expect(saved.get(2026)).toEqual({ fetchedAt: state.now, days: NEW });
    expect(changed).toEqual([2026]);
    expect(await service.year(2026)).toEqual(ok({ year: 2026, days: NEW }));
  });

  it('does not announce a refresh that changed nothing, but remembers it was checked', async () => {
    const { service, saved, state, calls, changed, settle } = setup({ 2026: { fetchedAt: 0, days: NEW } });

    await service.year(2026);
    await settle();

    expect(changed).toEqual([]);
    expect(saved.get(2026)?.fetchedAt).toBe(state.now);
    await service.year(2026);
    await settle();
    expect(calls).toEqual([2026]);
  });

  it('refreshes at most once a day per year, each year on its own', async () => {
    const { service, state, calls, settle } = setup({
      2026: { fetchedAt: 0, days: NEW },
      2027: { fetchedAt: 0, days: [] },
    });

    for (let turn = 0; turn < 3; turn += 1) {
      await service.year(2026);
      await settle();
    }
    await service.year(2027);
    await settle();
    expect(calls).toEqual([2026, 2027]);

    state.now += HOLIDAY_REFRESH_MS;
    await service.year(2026);
    await settle();
    expect(calls).toEqual([2026, 2027, 2026]);
  });

  it('keeps the cached list when a background refresh fails, logs it, and waits before retrying', async () => {
    const { service, saved, state, calls, changed, logged, settle } = setup({ 2026: { fetchedAt: 0, days: OLD } });
    state.answer = fail('NETWORK', 'offline');

    expect(await service.year(2026)).toEqual(ok({ year: 2026, days: OLD }));
    await settle();

    expect(saved.get(2026)).toEqual({ fetchedAt: 0, days: OLD });
    expect(changed).toEqual([]);
    expect(logged).toHaveLength(1);

    // 곧바로 다시 물어도 서버를 두드리지 않는다.
    state.now += HOLIDAY_RETRY_MS - MINUTE;
    await service.year(2026);
    await settle();
    expect(calls).toEqual([2026]);

    state.now += 2 * MINUTE;
    state.answer = ok({ year: 2026, days: NEW });
    expect(await service.year(2026)).toEqual(ok({ year: 2026, days: OLD }));
    await settle();
    expect(calls).toEqual([2026, 2026]);
    expect(changed).toEqual([2026]);
  });

  it('shares one request when both windows ask for an uncached year at once', async () => {
    const { service, calls, hold } = setup();
    const release = hold();

    const both = Promise.all([service.year(2026), service.year(2026)]);
    release();

    expect(await both).toEqual([ok({ year: 2026, days: NEW }), ok({ year: 2026, days: NEW })]);
    expect(calls).toEqual([2026]);
  });
});
