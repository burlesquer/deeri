import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import { createHolidayFetcher, type FetchLike } from './fetcher.js';
import { createHolidayRepository } from './repository.js';
import { registerHolidayRoutes } from './routes.js';
import { createHolidayService, type HolidayLogger, type HolidayService } from './service.js';

export interface HolidayOptions {
  /** 공공데이터포털 서비스 키. 없으면 날짜가 고정된 공휴일만 내려 주고 밖으로 나가지 않는다. */
  apiKey?: string;
  /** 테스트에서 응답을 바꿔 끼운다. */
  fetch?: FetchLike;
}

interface Deps {
  db: Db;
  clock: Clock;
  log: HolidayLogger;
  options: HolidayOptions;
}

/** 쉬는 날(공휴일) (계약은 @deeri/shared의 holidays.ts) */
export interface HolidayModule {
  /** 올해·내년을 다시 받아 온다. 타이머는 serve.ts가 건다. */
  refresh: HolidayService['refresh'];
  isHoliday: HolidayService['isHoliday'];
  registerRoutes(app: FastifyInstance, auth: AuthService): void;
}

export function createHolidayModule(deps: Deps): HolidayModule {
  const { apiKey, fetch } = deps.options;
  const service = createHolidayService({
    holidays: createHolidayRepository(deps.db),
    fetcher: apiKey ? createHolidayFetcher({ apiKey, ...(fetch ? { fetch } : {}) }) : null,
    clock: deps.clock,
    log: deps.log,
  });
  return {
    refresh: () => service.refresh(),
    isHoliday: service.isHoliday,
    registerRoutes: (app, auth) => registerHolidayRoutes(app, service, auth),
  };
}
