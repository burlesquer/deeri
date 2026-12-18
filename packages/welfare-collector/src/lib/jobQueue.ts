/** 대기열이 꽉 찼다. 호출한 쪽은 503으로 돌려준다. */
export class QueueFullError extends Error {
  constructor() {
    super('job queue is full');
    this.name = 'QueueFullError';
  }
}

/** 작업이 제한 시간을 넘겼다. */
export class JobTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`job timed out after ${Math.round(timeoutMs / 1000)}s`);
    this.name = 'JobTimeoutError';
  }
}

/** 워커가 종료 중이라 작업을 받지 않는다. */
export class QueueClosedError extends Error {
  constructor() {
    super('worker is shutting down');
    this.name = 'QueueClosedError';
  }
}

/** keepAlive를 부르면 제한 시간을 처음부터 다시 센다. 여러 단계를 잇는 긴 작업이 한 단계를 마칠 때마다 부른다. */
export type Job<T> = (signal: AbortSignal, keepAlive: () => void) => Promise<T>;

export interface JobQueueOptions {
  /** 작업 하나에 허용하는 최대 시간(keepAlive를 부르면 그때부터 다시 센다) */
  timeoutMs: number;
  /** 기다리는 작업(실행 중인 것 제외)의 최대 개수 */
  maxQueued: number;
  /** 시간 초과·종료로 중단시킨 작업이 정리(브라우저 종료)를 끝낼 때까지 기다려 주는 시간 */
  graceMs?: number;
}

export interface JobQueue {
  /** 차례가 오면 작업을 실행한다. 꽉 찼으면 QueueFullError, 시간 초과면 JobTimeoutError로 거절된다. */
  run<T>(job: Job<T>): Promise<T>;
  snapshot(): { busy: boolean; queued: number };
  /** 실행 중인 작업을 중단시키고 기다리던 작업은 모두 거절한다. */
  shutdown(): Promise<void>;
}

interface Waiting {
  start: () => Promise<void>;
  cancel: (error: Error) => void;
}

const DEFAULT_GRACE_MS = 10_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}

/**
 * 한 번에 하나씩, 들어온 순서대로 실행하는 대기열.
 * 우리카드에 같은 워커가 동시에 두 번 로그인하지 않게 하는 것이 목적이다.
 */
export function createJobQueue(options: JobQueueOptions): JobQueue {
  const { timeoutMs, maxQueued, graceMs = DEFAULT_GRACE_MS } = options;
  const waiting: Waiting[] = [];
  let current: { controller: AbortController; settled: Promise<void> } | null = null;
  let closed = false;

  async function execute<T>(job: Job<T>): Promise<T> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    let expire: () => void = () => undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      expire = () => reject(new JobTimeoutError(timeoutMs));
    });
    const startTimer = (): void => {
      clearTimeout(timer);
      timer = setTimeout(expire, timeoutMs);
    };
    // 이미 중단시킨 작업이 뒤늦게 불러도 타이머를 되살리지 않는다.
    const keepAlive = (): void => {
      if (!controller.signal.aborted && timer !== undefined) startTimer();
    };
    // 작업이 동기적으로 던져도 거절된 프라미스로 다룬다.
    const work = Promise.resolve().then(() => job(controller.signal, keepAlive));
    const settled = work.then(
      () => undefined,
      () => undefined,
    );
    current = { controller, settled };

    startTimer();
    try {
      return await Promise.race([work, timeout]);
    } catch (error) {
      if (error instanceof JobTimeoutError) {
        controller.abort(error);
        // 브라우저가 닫히기 전에 다음 작업이 로그인하지 않도록 잠깐 기다려 준다.
        await Promise.race([settled, delay(graceMs)]);
      }
      throw error;
    } finally {
      clearTimeout(timer);
      timer = undefined;
      current = null;
    }
  }

  function pump(): void {
    if (current !== null || closed) return;
    const next = waiting.shift();
    if (next) void next.start();
  }

  function run<T>(job: Job<T>): Promise<T> {
    if (closed) return Promise.reject(new QueueClosedError());
    if (waiting.length >= maxQueued) return Promise.reject(new QueueFullError());
    return new Promise<T>((resolve, reject) => {
      const start = async (): Promise<void> => {
        try {
          resolve(await execute(job));
        } catch (error) {
          reject(error);
        } finally {
          pump();
        }
      };
      if (current === null && waiting.length === 0) {
        void start();
        return;
      }
      waiting.push({ start, cancel: reject });
    });
  }

  async function shutdown(): Promise<void> {
    closed = true;
    for (const entry of waiting.splice(0)) entry.cancel(new QueueClosedError());
    const running = current;
    if (running === null) return;
    running.controller.abort(new QueueClosedError());
    await Promise.race([running.settled, delay(graceMs)]);
  }

  return {
    run,
    snapshot: () => ({ busy: current !== null, queued: waiting.length }),
    shutdown,
  };
}
