import { SECOND_MS } from '../../lib/clock.js';
import type { WelfareJobs } from './jobs.js';

const TICK_MS = 20 * SECOND_MS;

export interface SchedulerLogger {
  warn(fields: object, message: string): void;
}

export interface WelfareScheduler {
  stop(): void;
}

/**
 * 예약 작업을 돌리는 타이머. 켜자마자 한 번, 그 뒤로 20초마다 "지금 돌릴 것"을 확인한다.
 * main.ts에서만 켠다(테스트는 jobs를 직접 부른다).
 */
export function startWelfareScheduler(
  jobs: Pick<WelfareJobs, 'runDue'>,
  log: SchedulerLogger,
  tickMs: number = TICK_MS,
): WelfareScheduler {
  const tick = (): void => {
    jobs.runDue().catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);
      log.warn({ reason }, 'welfare scheduler tick failed');
    });
  };
  tick();
  const timer = setInterval(tick, tickMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
