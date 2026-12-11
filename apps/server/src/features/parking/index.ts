import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import type { AuthService } from '../auth/service.js';
import type { UserRepository } from '../auth/userRepository.js';
import type { TeamRepository } from '../teams/repository.js';
import type { TeamParkingHooks } from '../teams/service.js';
import { createParkingAccountRepository } from './accountRepository.js';
import { createParkingAccountService } from './accountService.js';
import { createParkingTeamHooks } from './cleanup.js';
import { createParkingRequestRepository } from './requestRepository.js';
import { createParkingRequestService } from './requestService.js';
import { registerParkingRoutes } from './routes.js';

interface Deps {
  db: Db;
  users: UserRepository;
  teams: TeamRepository;
  clock: Clock;
}

/** 주차 할인권 (계약은 @deeri/shared의 parking.ts). 서버는 아이파킹에 아무것도 보내지 않는다. */
export interface ParkingModule {
  /** 팀 서비스가 팀 삭제·나가기·주차 관리자 변경 때 부른다. */
  hooks: TeamParkingHooks;
  registerRoutes(app: FastifyInstance, auth: AuthService): void;
}

export function createParkingModule(deps: Deps): ParkingModule {
  const { db, users, teams, clock } = deps;
  const accounts = createParkingAccountRepository(db);
  const requests = createParkingRequestRepository(db);
  const services = {
    account: createParkingAccountService({ users, teams, accounts, requests, clock }),
    requests: createParkingRequestService({ db, accounts, requests, clock }),
  };

  return {
    hooks: createParkingTeamHooks(accounts, requests),
    registerRoutes: (app, auth) => registerParkingRoutes(app, services, auth),
  };
}
