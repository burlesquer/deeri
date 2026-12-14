import { DAY_MS } from '../../lib/clock.js';
import type { HolidayService } from './service.js';

export interface HolidayScheduler {
  stop(): void;
}

/**
 * 켜자마자 한 번, 그 뒤로 24시간마다 공휴일을 다시 받아 온다. 기다리지 않으므로 받아 오지 못해도 서버는 뜬다.
 * serve.ts에서만 켠다(테스트는 service.refresh를 직접 부른다).
 */
export function startHolidayScheduler(
  service: Pick<HolidayService, 'refresh'>,
  log: { warn(fields: object, message: string): void },
  intervalMs: number = DAY_MS,
): HolidayScheduler {
  const tick = (): void => {
    // refresh는 던지지 않게 만들었지만, 저장(DB) 오류까지 여기서 막아 프로세스가 죽지 않게 한다.
    service.refresh().catch((error: unknown) => {
      log.warn({ reason: error instanceof Error ? error.name : 'unknown' }, 'holiday scheduler tick failed');
    });
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
