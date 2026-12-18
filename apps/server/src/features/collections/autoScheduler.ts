import { SECOND_MS } from '../../lib/clock.js';
import type { AutoCollection, AutoLogger } from './autoService.js';

const TICK_MS = 20 * SECOND_MS;

export interface AutoScheduler {
  stop(): void;
}

/** 자동 취합 요청의 타이머. 켜자마자 한 번, 그 뒤로 20초마다 보낼 것을 확인한다. serve.ts에서만 켠다. */
export function startAutoScheduler(
  autos: readonly Pick<AutoCollection, 'runDue'>[],
  log: AutoLogger,
  tickMs: number = TICK_MS,
): AutoScheduler {
  const tick = (): void => {
    for (const auto of autos) {
      try {
        auto.runDue();
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error);
        log.warn({ reason }, 'auto collection tick failed');
      }
    }
  };
  tick();
  const timer = setInterval(tick, tickMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
