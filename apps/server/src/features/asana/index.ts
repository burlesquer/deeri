import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import { createAsanaMeetingRepository } from './repository.js';
import { registerAsanaMeetingRoutes } from './routes.js';
import { createAsanaMeetingService } from './service.js';

interface Deps {
  db: Db;
  clock: Clock;
}

/** 아사나 회의의 "봤다" 기록 (계약은 @deeri/shared의 asana-meetings.ts). 서버는 아사나를 부르지 않는다. */
export interface AsanaMeetingModule {
  registerRoutes(app: FastifyInstance, auth: AuthService): void;
}

export function createAsanaMeetingModule({ db, clock }: Deps): AsanaMeetingModule {
  const service = createAsanaMeetingService({ db, meetings: createAsanaMeetingRepository(db), clock });
  return { registerRoutes: (app, auth) => registerAsanaMeetingRoutes(app, service, auth) };
}
