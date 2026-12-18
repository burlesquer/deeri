import {
  collectorCredentialsSchema,
  type CollectorCaptureRequest,
  type CollectorCaptureResult,
  type CollectorCollectMonthsRequest,
  type CollectorCollectMonthsResult,
  type CollectorCollectRequest,
  type CollectorCollectResult,
  type CollectorCredentials,
  type CollectorFailure,
  type CollectorMonthHandler,
  type CollectorVerifyResult,
} from '@deeri/shared';
import type { Driver } from './drivers/driver.js';
import { createFakeDriver } from './drivers/fake.js';
import { createWooricardDriver, type WooricardTestOverrides } from './drivers/wooricard/index.js';
import { createJobQueue, JobTimeoutError, QueueClosedError, QueueFullError } from './lib/jobQueue.js';
import { redactSecrets } from './lib/redact.js';

const DEFAULT_JOB_TIMEOUT_MS = 240_000;
/** 기다리는 작업이 이보다 많으면 받지 않는다. 앱이 같은 요청을 끝없이 쌓는 것을 막는다. */
const MAX_QUEUED_JOBS = 20;
const MAX_DETAIL_LENGTH = 300;

export interface CollectorOptions {
  /** 기본 'wooricard'. 'fake'는 브라우저도 네트워크도 쓰지 않는 개발·테스트용이다. */
  driver?: 'wooricard' | 'fake';
  /** 직접 지정한 브라우저 실행 파일. 없으면 이 PC의 Chrome을 찾는다. */
  browserPath?: string;
  /** 이 아래에 작업마다 새 프로필 폴더를 만들고, 작업이 끝나면 지운다. */
  userDataRoot: string;
  /** 작업 하나(로그인~로그아웃)에 허용하는 시간. 기본 240초. 넘기면 브라우저를 끝내고 SITE_ERROR. collectMonths는 한 달마다 다시 센다. */
  jobTimeoutMs?: number;
  /** 단계 이름만 받는다. 아이디·비밀번호·카드번호·내역 같은 값은 절대 넘어가지 않는다. */
  onNote?: (note: string) => void;
}

export interface Collector {
  verify(credentials: CollectorCredentials): Promise<CollectorVerifyResult>;
  collect(request: CollectorCollectRequest): Promise<CollectorCollectResult>;
  /** 한 번 로그인해서 여러 달을 차례로 수집한다. 한 달을 마칠 때마다 onMonth로 넘긴다. */
  collectMonths(
    request: CollectorCollectMonthsRequest,
    onMonth: CollectorMonthHandler,
  ): Promise<CollectorCollectMonthsResult>;
  capture(request: CollectorCaptureRequest): Promise<CollectorCaptureResult>;
  /** 돌고 있거나 기다리는 작업이 있는지 */
  readonly busy: boolean;
  /** 돌던 작업을 중단하고, 기다리던 작업은 거절하고, 브라우저를 끝낸다. */
  dispose(): Promise<void>;
}

/** 테스트에서만 쓰는 값. 패키지 밖으로 내보내지 않는다(src/index.ts에 없다). */
export interface CollectorInternals {
  /** 드라이버를 통째로 바꿔 끼운다. */
  driverOverride?: Driver;
  wooricard?: WooricardTestOverrides;
  clock?: () => Date;
  /** 중단시킨 작업이 브라우저를 닫을 때까지 기다려 주는 시간 */
  timeoutGraceMs?: number;
  maxQueued?: number;
}

type JobKind = 'verify' | 'collect' | 'collect-months' | 'capture';

function secretsOf(credentials: CollectorCredentials): readonly string[] {
  return [credentials.loginId, credentials.password, credentials.cardSuffix];
}

/** 타입 밖의 값이 들어와도 던지지 않도록, 가릴 값을 문자열인 것만 모은다. */
function secretsFromUnknown(credentials: unknown): readonly string[] {
  if (typeof credentials !== 'object' || credentials === null) return [];
  return Object.values(credentials).filter((value): value is string => typeof value === 'string');
}

function siteError(detail: string, secrets: readonly string[]): CollectorFailure {
  return { ok: false, reason: 'SITE_ERROR', detail: redactSecrets(detail, secrets).slice(0, MAX_DETAIL_LENGTH) };
}

function createDriver(options: CollectorOptions, internals: CollectorInternals, note: (text: string) => void): Driver {
  if (internals.driverOverride) return internals.driverOverride;
  if (options.driver === 'fake') return createFakeDriver();
  return createWooricardDriver({
    browserPath: options.browserPath,
    userDataRoot: options.userDataRoot,
    onNote: note,
    ...(internals.clock ? { clock: internals.clock } : {}),
    ...(internals.wooricard ? { testOverrides: internals.wooricard } : {}),
  });
}

/**
 * 수집기를 만든다. 작업은 한 번에 하나씩, 들어온 순서대로 돈다
 * (같은 PC에서 우리카드에 동시에 두 번 로그인하지 않게).
 * 세 작업 모두 예외를 던지지 않고, 실패는 `{ ok: false, reason, detail }`로 돌려준다.
 */
export function createCollectorWithInternals(options: CollectorOptions, internals: CollectorInternals = {}): Collector {
  const note = (text: string): void => {
    try {
      options.onNote?.(text);
    } catch {
      // 알림을 받는 쪽의 오류가 수집을 망치지 않게 한다.
    }
  };
  const driver = createDriver(options, internals, note);
  const queue = createJobQueue({
    timeoutMs: options.jobTimeoutMs ?? DEFAULT_JOB_TIMEOUT_MS,
    maxQueued: internals.maxQueued ?? MAX_QUEUED_JOBS,
    ...(internals.timeoutGraceMs === undefined ? {} : { graceMs: internals.timeoutGraceMs }),
  });

  async function run<R extends { ok: true }>(
    kind: JobKind,
    credentials: CollectorCredentials,
    work: (signal: AbortSignal, keepAlive: () => void) => Promise<R | CollectorFailure>,
  ): Promise<R | CollectorFailure> {
    const parsed = collectorCredentialsSchema.safeParse(credentials);
    if (!parsed.success) return siteError('invalid credentials format', secretsFromUnknown(credentials));
    const secrets = secretsOf(parsed.data);

    note(`${kind}:queued`);
    let result: R | CollectorFailure;
    try {
      const raw = await queue.run((signal, keepAlive) => {
        note(`${kind}:start`);
        return work(signal, keepAlive);
      });
      // 드라이버가 만든 상세도 내보내기 직전에 한 번 더 가린다.
      result = raw.ok ? raw : { ...raw, detail: redactSecrets(raw.detail, secrets).slice(0, MAX_DETAIL_LENGTH) };
    } catch (error) {
      if (error instanceof QueueFullError) result = siteError('too many jobs are waiting', secrets);
      else if (error instanceof QueueClosedError) result = siteError('the collector was disposed', secrets);
      else if (error instanceof JobTimeoutError) result = siteError(error.message, secrets);
      else result = siteError(error instanceof Error ? error.message : 'unknown error', secrets);
    }
    note(result.ok ? `${kind}:ok` : `${kind}:failed ${result.reason}`);
    return result;
  }

  async function collectMonths(
    request: CollectorCollectMonthsRequest,
    onMonth: CollectorMonthHandler,
  ): Promise<CollectorCollectMonthsResult> {
    // 시간 초과처럼 드라이버 밖에서 끝난 실패도 어느 달이었는지 알 수 있게 여기서 적어 둔다.
    let month: string | null = null;
    const result = await run<{ ok: true }>('collect-months', request.credentials, (signal, keepAlive) =>
      driver.collectMonths(
        request,
        {
          started: (next) => {
            month = next;
          },
          done: async (finished, items) => {
            const goOn = await onMonth(finished, items);
            month = null;
            keepAlive();
            return goOn;
          },
        },
        signal,
      ),
    );
    return result.ok ? result : { ...result, month };
  }

  return {
    collectMonths,
    verify: (credentials) =>
      run<{ ok: true }>('verify', credentials, (signal) => driver.verify(credentials, signal)),
    collect: (request) =>
      run<Extract<CollectorCollectResult, { ok: true }>>('collect', request.credentials, (signal) =>
        driver.collect(request, signal),
      ),
    capture: (request) =>
      run<Extract<CollectorCaptureResult, { ok: true }>>('capture', request.credentials, (signal) =>
        driver.capture(request, signal),
      ),
    get busy(): boolean {
      const { busy, queued } = queue.snapshot();
      return busy || queued > 0;
    },
    dispose: () => queue.shutdown(),
  };
}
