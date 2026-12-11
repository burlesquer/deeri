import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import type { TeamFeatureHooks } from '../teams/service.js';
import { createBoardRepository } from './boardRepository.js';
import { createBoardService } from './boardService.js';
import { createTeamSpaceHooks } from './cleanup.js';
import { registerTeamSpaceRoutes } from './routes.js';
import { createScheduleRepository } from './scheduleRepository.js';
import { createScheduleService } from './scheduleService.js';

interface Deps {
  db: Db;
  clock: Clock;
}

/** 팀 게시판 · 팀 일정 (계약은 @deeri/shared의 team-space.ts) */
export interface TeamSpaceModule {
  /** 팀 서비스가 팀 삭제·나가기 때 부른다. */
  hooks: TeamFeatureHooks;
  registerRoutes(app: FastifyInstance, auth: AuthService): void;
}

export function createTeamSpaceModule(deps: Deps): TeamSpaceModule {
  const { db, clock } = deps;
  const boardRepo = createBoardRepository(db);
  const scheduleRepo = createScheduleRepository(db);
  const services = {
    board: createBoardService({ db, board: boardRepo, clock }),
    schedule: createScheduleService({ db, schedule: scheduleRepo, clock }),
  };

  return {
    hooks: createTeamSpaceHooks(boardRepo, scheduleRepo),
    registerRoutes: (app, auth) => registerTeamSpaceRoutes(app, services, auth),
  };
}
