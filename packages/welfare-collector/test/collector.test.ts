import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCollectorWithInternals, type Collector, type CollectorInternals, type CollectorOptions } from '../src/collector.js';
import type { Driver } from '../src/drivers/driver.js';
import { createFakeDriver } from '../src/drivers/fake.js';
import * as publicApi from '../src/index.js';

const credentials = { loginId: 'hong.gildong', password: 'S3cret!pw', cardSuffix: '7890' };
const collectRequest = { credentials, month: '2026-11', today: '2026-12-09', knownApprovalNos: [] };

interface Gate {
  promise: Promise<void>;
  open: () => void;
}

function gate(): Gate {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 15));

function stubDriver(over: Partial<Driver>): Driver {
  return { ...createFakeDriver(), ...over };
}

describe('collector', () => {
  let root: string;
  const collectors: Collector[] = [];

  const make = (internals: CollectorInternals = {}, options: Partial<CollectorOptions> = {}): Collector => {
    const collector = createCollectorWithInternals({ userDataRoot: root, driver: 'fake', ...options }, internals);
    collectors.push(collector);
    return collector;
  };

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'wc-collector-test-'));
  });

  afterEach(async () => {
    await Promise.all(collectors.splice(0).map((collector) => collector.dispose()));
    await rm(root, { recursive: true, force: true });
  });

  it('exposes exactly the public API', () => {
    expect(Object.keys(publicApi).sort()).toEqual(['browserCandidates', 'createCollector', 'findBrowser', 'firstExisting']);
    const collector = publicApi.createCollector({ userDataRoot: root, driver: 'fake' });
    collectors.push(collector);
    expect(Object.keys(collector).sort()).toEqual(['busy', 'capture', 'collect', 'collectMonths', 'dispose', 'verify']);
    expect(collector.busy).toBe(false);
  });

  it('runs the fake driver end to end', async () => {
    const collector = make();
    expect(await collector.verify(credentials)).toEqual({ ok: true });
    const collected = await collector.collect(collectRequest);
    expect(collected.ok && collected.items.length > 0).toBe(true);
    const captured = await collector.capture(collectRequest);
    expect(captured.ok && captured.png instanceof Uint8Array).toBe(true);
    expect(await collector.verify({ ...credentials, password: 'wrong' })).toMatchObject({ ok: false, reason: 'LOGIN_FAILED' });
  });

  it('runs one job at a time in arrival order and reports busy', async () => {
    const order: string[] = [];
    let running = 0;
    let maxRunning = 0;
    const hold = gate();
    const track = async (name: string): Promise<void> => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      order.push(name);
      await hold.promise;
      running -= 1;
    };
    const collector = make({
      driverOverride: stubDriver({
        verify: async () => {
          await track('verify');
          return { ok: true };
        },
        collect: async () => {
          await track('collect');
          return { ok: true, items: [] };
        },
        capture: async () => {
          await track('capture');
          return { ok: true, png: new Uint8Array([1]) };
        },
      }),
    });
    const jobs = [collector.capture(collectRequest), collector.verify(credentials), collector.collect(collectRequest)];
    await settle();
    expect(collector.busy).toBe(true);
    expect(order).toEqual(['capture']);
    hold.open();
    await Promise.all(jobs);
    expect(order).toEqual(['capture', 'verify', 'collect']);
    expect(maxRunning).toBe(1);
    expect(collector.busy).toBe(false);
  });

  it('never retries: a LOGIN_FAILED job calls the driver exactly once', async () => {
    let calls = 0;
    const collector = make({
      driverOverride: stubDriver({
        verify: async () => {
          calls += 1;
          return { ok: false, reason: 'LOGIN_FAILED', detail: 'rejected' };
        },
      }),
    });
    expect(await collector.verify(credentials)).toMatchObject({ ok: false, reason: 'LOGIN_FAILED' });
    expect(calls).toBe(1);
  });

  it('turns a timeout into SITE_ERROR, aborts the job and keeps working', async () => {
    let aborted = false;
    const collector = make(
      {
        timeoutGraceMs: 50,
        driverOverride: stubDriver({
          collect: (_request, signal) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                aborted = true;
                reject(new Error('browser killed'));
              });
            }),
        }),
      },
      { jobTimeoutMs: 30 },
    );
    expect(await collector.collect(collectRequest)).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(aborted).toBe(true);
    expect(await collector.verify(credentials)).toEqual({ ok: true });
  });

  it('collects several months in one job: hands over each month, and stops when told to', async () => {
    const collector = make();
    const months = ['2026-11', '2026-10', '2026-09'].map((month) => ({ month, knownApprovalNos: [] }));
    const seen: string[] = [];
    const result = await collector.collectMonths({ credentials, months, today: '2026-12-09' }, async (month, items) => {
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((item) => item.date.startsWith(month))).toBe(true);
      seen.push(month);
      return month !== '2026-10';
    });
    expect(result).toEqual({ ok: true });
    expect(seen).toEqual(['2026-11', '2026-10']);
  });

  it('gives every month the full time limit, and names the month that ran out of it', async () => {
    const months = ['2026-11', '2026-10', '2026-09', '2026-08'].map((month) => ({ month, knownApprovalNos: [] }));
    const collector = make(
      {
        timeoutGraceMs: 10,
        driverOverride: stubDriver({
          collectMonths: async (request, sink) => {
            for (const { month } of request.months) {
              sink.started(month);
              // 세 달을 합치면 제한 시간을 넘지만 한 달씩은 넘지 않는다. 마지막 달은 멈춘다.
              await new Promise((resolve) => setTimeout(resolve, month === '2026-08' ? 5_000 : 120));
              await sink.done(month, []);
            }
            return { ok: true };
          },
        }),
      },
      { jobTimeoutMs: 250 },
    );
    const seen: string[] = [];
    const result = await collector.collectMonths({ credentials, months, today: '2026-12-09' }, async (month) => {
      seen.push(month);
      return true;
    });
    expect(seen).toEqual(['2026-11', '2026-10', '2026-09']);
    expect(result).toMatchObject({ ok: false, reason: 'SITE_ERROR', month: '2026-08' });
  });

  it('names no month when the login itself failed', async () => {
    const result = await make().collectMonths(
      { credentials: { ...credentials, password: 'wrong' }, months: [{ month: '2026-11', knownApprovalNos: [] }], today: '2026-12-09' },
      async () => true,
    );
    expect(result).toMatchObject({ ok: false, reason: 'LOGIN_FAILED', month: null });
  });

  it('never throws and never leaks credentials when the driver throws', async () => {
    const collector = make({
      driverOverride: stubDriver({
        verify: async (creds) => {
          throw new Error(`typing ${creds.loginId} / ${creds.password} on card ${creds.cardSuffix} failed`);
        },
        collect: () => {
          throw new Error('sync boom S3cret!pw');
        },
        capture: async (request) => ({ ok: false, reason: 'SITE_ERROR', detail: `echo ${request.credentials.password}` }),
      }),
    });
    const results = [
      await collector.verify(credentials),
      await collector.collect(collectRequest),
      await collector.capture(collectRequest),
    ];
    for (const result of results) {
      expect(result).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
      for (const secret of Object.values(credentials)) expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  it('rejects malformed credentials without calling the driver', async () => {
    let calls = 0;
    const collector = make({
      driverOverride: stubDriver({
        verify: async () => {
          calls += 1;
          return { ok: true };
        },
      }),
    });
    const bad = await collector.verify({ ...credentials, cardSuffix: '78a0' });
    expect(bad).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(JSON.stringify(bad)).not.toContain(credentials.password);
    // 타입을 무시하고 들어온 값에도 던지지 않는다.
    const junk = await collector.verify(null as unknown as typeof credentials);
    expect(junk).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(calls).toBe(0);
  });

  it('reports SITE_ERROR for a malformed month instead of throwing', async () => {
    const collector = createCollectorWithInternals({ userDataRoot: root, browserPath: process.execPath });
    collectors.push(collector);
    expect(await collector.collect({ ...collectRequest, month: '2026-13' })).toMatchObject({
      ok: false,
      reason: 'SITE_ERROR',
    });
  });

  it('dispose aborts the running job, rejects waiting ones and refuses new ones', async () => {
    let aborted = false;
    const collector = make({
      timeoutGraceMs: 200,
      driverOverride: stubDriver({
        verify: (_creds, signal) =>
          new Promise((resolve) => {
            signal.addEventListener('abort', () => {
              aborted = true;
              resolve({ ok: false, reason: 'SITE_ERROR', detail: 'aborted' });
            });
          }),
      }),
    });
    const running = collector.verify(credentials);
    const waiting = collector.collect(collectRequest);
    await settle();
    await collector.dispose();
    expect(aborted).toBe(true);
    expect(await running).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(await waiting).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(await collector.verify(credentials)).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    expect(collector.busy).toBe(false);
    await collector.dispose();
  });

  it('caps the waiting line', async () => {
    const hold = gate();
    const collector = make({
      maxQueued: 1,
      driverOverride: stubDriver({
        verify: async () => {
          await hold.promise;
          return { ok: true };
        },
      }),
    });
    const accepted = [collector.verify(credentials), collector.verify(credentials)];
    await settle();
    expect(await collector.verify(credentials)).toMatchObject({ ok: false, reason: 'SITE_ERROR' });
    hold.open();
    expect(await Promise.all(accepted)).toEqual([{ ok: true }, { ok: true }]);
  });

  it('passes only step names to onNote and survives a throwing listener', async () => {
    const notes: string[] = [];
    const collector = make({}, { onNote: (note) => notes.push(note) });
    await collector.verify(credentials);
    await collector.verify({ ...credentials, password: 'wrong' });
    expect(notes).toEqual(['verify:queued', 'verify:start', 'verify:ok', 'verify:queued', 'verify:start', 'verify:failed LOGIN_FAILED']);
    for (const secret of Object.values(credentials)) expect(notes.join('\n')).not.toContain(secret);

    const noisy = make({}, {
      onNote: () => {
        throw new Error('listener bug');
      },
    });
    expect(await noisy.verify(credentials)).toEqual({ ok: true });
  });

  it('reports BROWSER_NOT_FOUND before any login when the chosen browser does not exist', async () => {
    const notes: string[] = [];
    const collector = createCollectorWithInternals({
      userDataRoot: root,
      browserPath: path.join(root, 'no-such-browser.exe'),
      onNote: (note) => notes.push(note),
    });
    collectors.push(collector);
    expect(await collector.verify(credentials)).toMatchObject({ ok: false, reason: 'BROWSER_NOT_FOUND' });
    expect(await collector.collect(collectRequest)).toMatchObject({ ok: false, reason: 'BROWSER_NOT_FOUND' });
    expect(await collector.capture(collectRequest)).toMatchObject({ ok: false, reason: 'BROWSER_NOT_FOUND' });
    expect(notes).not.toContain('browser:launch');
    expect(notes).not.toContain('login:start');
    // 프로필 폴더도 만들지 않는다.
    expect(await readdir(root)).toEqual([]);
  });
});
