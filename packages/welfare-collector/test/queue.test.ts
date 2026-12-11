import { describe, expect, it } from 'vitest';
import { createJobQueue, JobTimeoutError, QueueClosedError, QueueFullError } from '../src/lib/jobQueue.js';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('job queue', () => {
  it('runs jobs one at a time in arrival order', async () => {
    const queue = createJobQueue({ timeoutMs: 1000, maxQueued: 10 });
    const order: string[] = [];
    const gates = [deferred<void>(), deferred<void>(), deferred<void>()];
    let running = 0;
    let maxRunning = 0;
    const results = gates.map((gate, i) =>
      queue.run(async () => {
        running += 1;
        maxRunning = Math.max(maxRunning, running);
        order.push(`start${i}`);
        await gate.promise;
        order.push(`end${i}`);
        running -= 1;
        return i;
      }),
    );
    await tick();
    expect(queue.snapshot()).toEqual({ busy: true, queued: 2 });
    gates[2]?.resolve();
    gates[1]?.resolve();
    await tick();
    expect(order).toEqual(['start0']);
    gates[0]?.resolve();
    expect(await Promise.all(results)).toEqual([0, 1, 2]);
    expect(order).toEqual(['start0', 'end0', 'start1', 'end1', 'start2', 'end2']);
    expect(maxRunning).toBe(1);
    expect(queue.snapshot()).toEqual({ busy: false, queued: 0 });
  });

  it('keeps going after a job throws', async () => {
    const queue = createJobQueue({ timeoutMs: 1000, maxQueued: 10 });
    const failed = queue.run(async () => {
      throw new Error('boom');
    });
    const next = queue.run(async () => 'fine');
    await expect(failed).rejects.toThrow('boom');
    expect(await next).toBe('fine');
  });

  it('rejects new jobs once the waiting line is at the cap', async () => {
    const queue = createJobQueue({ timeoutMs: 1000, maxQueued: 2 });
    const gate = deferred<void>();
    const running = queue.run(() => gate.promise);
    const waiting = [queue.run(async () => 1), queue.run(async () => 2)];
    await expect(queue.run(async () => 3)).rejects.toBeInstanceOf(QueueFullError);
    expect(queue.snapshot()).toEqual({ busy: true, queued: 2 });
    gate.resolve();
    await running;
    expect(await Promise.all(waiting)).toEqual([1, 2]);
  });

  it('times out a stuck job, aborts its signal and waits for it to release before the next', async () => {
    const queue = createJobQueue({ timeoutMs: 30, maxQueued: 10, graceMs: 1000 });
    const events: string[] = [];
    const stuck = queue.run(
      (signal) =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            events.push('aborted');
            // 브라우저를 닫는 데 걸리는 시간
            setTimeout(() => {
              events.push('released');
              reject(new Error('browser closed'));
            }, 20);
          });
        }),
    );
    const next = queue.run(async () => {
      events.push('next');
      return 'ok';
    });
    await expect(stuck).rejects.toBeInstanceOf(JobTimeoutError);
    expect(await next).toBe('ok');
    expect(events).toEqual(['aborted', 'released', 'next']);
  });

  it('moves on after the grace period when a timed-out job never settles', async () => {
    const queue = createJobQueue({ timeoutMs: 20, maxQueued: 10, graceMs: 20 });
    const stuck = queue.run(() => new Promise<never>(() => undefined));
    const next = queue.run(async () => 'ok');
    await expect(stuck).rejects.toBeInstanceOf(JobTimeoutError);
    expect(await next).toBe('ok');
  });

  it('aborts the running job and rejects waiting ones on shutdown', async () => {
    const queue = createJobQueue({ timeoutMs: 10_000, maxQueued: 10, graceMs: 200 });
    let aborted = false;
    const running = queue.run(
      (signal) =>
        new Promise<string>((resolve) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            resolve('stopped');
          });
        }),
    );
    const waiting = queue.run(async () => 'never');
    const waitingOutcome = waiting.then(
      () => 'resolved',
      (error: unknown) => error,
    );
    await tick();
    await queue.shutdown();
    expect(aborted).toBe(true);
    expect(await running).toBe('stopped');
    expect(await waitingOutcome).toBeInstanceOf(QueueClosedError);
    await expect(queue.run(async () => 1)).rejects.toBeInstanceOf(QueueClosedError);
  });
});
