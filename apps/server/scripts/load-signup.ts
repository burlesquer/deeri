/**
 * 동시 가입 부하 스크립트 (npm test에 포함되지 않는다).
 *
 * 서버를 띄우지 않는다. 개발용 발신기(ALLOW_DEV_SENDER=1)로 이미 떠 있는 서버 주소를 받아,
 * N명이 동시에 "인증번호 요청 → 확인 → 가입 → 로그인"을 하는 상황을 만든다.
 *
 *   npm run load:signup -w @deeri/server -- http://127.0.0.1:8799 50
 *
 * 실제 Slack으로 보내는 서버에는 쓸 수 없다(응답에 devCode가 있어야 한다).
 */
import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const DEFAULT_PEOPLE = 50;
const PROBE_INTERVAL_MS = 25;
const PASSWORD = 'load-test-password-1';
const STEPS = ['request', 'confirm', 'signup', 'login'] as const;
type Step = (typeof STEPS)[number];

interface Envelope {
  success: boolean;
  data: Record<string, unknown> | null;
  error: { code: string } | null;
}

interface StepResult {
  step: Step;
  ms: number;
  /** 성공이면 null */
  errorCode: string | null;
}

interface PersonResult {
  steps: StepResult[];
  totalMs: number;
  succeeded: boolean;
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function readArgs(): { baseUrl: string; people: number } {
  const [baseUrl, count] = process.argv.slice(2);
  if (!baseUrl || !/^https?:\/\//.test(baseUrl)) {
    fail('usage: load-signup <baseUrl> [people]   e.g. http://127.0.0.1:8799 50');
  }
  const people = count === undefined ? DEFAULT_PEOPLE : Number(count);
  if (!Number.isInteger(people) || people < 1) fail('people must be a positive integer');
  return { baseUrl: baseUrl.replace(/\/$/, ''), people };
}

async function post(baseUrl: string, path: string, body: object): Promise<Envelope> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await response.json()) as Envelope;
}

/** 한 사람의 가입 과정. 어느 단계에서든 실패하면 거기서 멈춘다. */
async function signUpOnePerson(baseUrl: string, runId: string, index: number): Promise<PersonResult> {
  const suffix = String(index).padStart(3, '0');
  const slackId = `U${runId}${suffix}`;
  const loginId = `ld${runId.toLowerCase()}_${suffix}`;
  const steps: StepResult[] = [];
  const startedAt = performance.now();

  const run = async (step: Step, path: string, body: object): Promise<Envelope | null> => {
    const stepStartedAt = performance.now();
    let errorCode: string | null = null;
    let envelope: Envelope | null = null;
    try {
      envelope = await post(baseUrl, path, body);
      if (!envelope.success) errorCode = envelope.error?.code ?? 'UNKNOWN';
    } catch {
      errorCode = 'NETWORK';
    }
    steps.push({ step, ms: performance.now() - stepStartedAt, errorCode });
    return errorCode === null ? envelope : null;
  };
  const finish = (succeeded: boolean): PersonResult => ({
    steps,
    totalMs: performance.now() - startedAt,
    succeeded,
  });

  const requested = await run('request', '/auth/verification/request', { slackId, purpose: 'signup' });
  const code = requested?.data?.['devCode'];
  if (typeof code !== 'string') {
    if (requested) fail('No devCode in the response: this server is not running the dev sender.');
    return finish(false);
  }
  const confirmed = await run('confirm', '/auth/verification/confirm', {
    slackId,
    purpose: 'signup',
    code,
  });
  if (!confirmed) return finish(false);
  const verificationToken = confirmed.data?.['verificationToken'];
  const signedUp = await run('signup', '/auth/signup', {
    verificationToken,
    loginId,
    nickname: `부하${loginId.slice(-4)}`,
    password: PASSWORD,
  });
  if (!signedUp) return finish(false);
  const loggedIn = await run('login', '/auth/login', { loginId, password: PASSWORD });
  return finish(loggedIn !== null);
}

/** 가입이 몰리는 동안 가벼운 요청이 얼마나 빨리 돌아오는지 잰다(이벤트 루프가 막히지 않는지). */
function startProbe(baseUrl: string): () => Promise<number[]> {
  const latencies: number[] = [];
  let running = true;
  const loop = (async () => {
    while (running) {
      const startedAt = performance.now();
      try {
        await (await fetch(`${baseUrl}/me`)).arrayBuffer();
        latencies.push(performance.now() - startedAt);
      } catch {
        // 탐침 실패는 세지 않는다. 본 결과에 NETWORK로 드러난다.
      }
      await new Promise((resolve) => setTimeout(resolve, PROBE_INTERVAL_MS));
    }
  })();
  return async () => {
    running = false;
    await loop;
    return latencies;
  };
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return Number.NaN;
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)] ?? Number.NaN;
}

function summarize(label: string, values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  const cell = (value: number) => `${value.toFixed(0)}ms`.padStart(8);
  return [
    label.padEnd(10),
    String(sorted.length).padStart(5),
    cell(percentile(sorted, 0.5)),
    cell(percentile(sorted, 0.95)),
    cell(sorted[sorted.length - 1] ?? Number.NaN),
  ].join(' ');
}

function report(people: number, results: PersonResult[], wallMs: number, probe: number[]): string {
  const errors = new Map<string, number>();
  for (const { step, errorCode } of results.flatMap((r) => r.steps)) {
    if (errorCode === null) continue;
    const key = `${step}:${errorCode}`;
    errors.set(key, (errors.get(key) ?? 0) + 1);
  }
  const stepLines = STEPS.map((step) =>
    summarize(
      step,
      results.flatMap((r) => r.steps.filter((s) => s.step === step).map((s) => s.ms)),
    ),
  );
  return [
    `people: ${people}   succeeded: ${results.filter((r) => r.succeeded).length}   wall time: ${wallMs.toFixed(0)}ms`,
    `errors: ${errors.size === 0 ? 'none' : [...errors].map(([key, count]) => `${key} x${count}`).join(', ')}`,
    `${'step'.padEnd(10)} ${'count'.padStart(5)} ${'p50'.padStart(8)} ${'p95'.padStart(8)} ${'max'.padStart(8)}`,
    ...stepLines,
    summarize('per person', results.map((r) => r.totalMs)),
    summarize('probe /me', probe),
  ].join('\n');
}

const { baseUrl, people } = readArgs();
// 실행마다 다른 slackId·loginId를 써서 같은 서버에 여러 번 돌릴 수 있게 한다.
const runId = randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
const stopProbe = startProbe(baseUrl);
const startedAt = performance.now();
const results = await Promise.all(
  Array.from({ length: people }, (_, index) => signUpOnePerson(baseUrl, runId, index)),
);
const wallMs = performance.now() - startedAt;
process.stdout.write(`${report(people, results, wallMs, await stopProbe())}\n`);
process.exit(results.every((r) => r.succeeded) ? 0 : 1);
