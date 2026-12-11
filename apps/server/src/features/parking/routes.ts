import {
  parkingAccountPushSchema,
  parkingAdminQuerySchema,
  parkingApproveSchema,
  parkingMineQuerySchema,
  parkingRejectSchema,
  parkingRequestCreateSchema,
  parkingRequestRefSchema,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { ParkingAccountService } from './accountService.js';
import type { ParkingRequestService } from './requestService.js';

export interface ParkingRouteServices {
  account: ParkingAccountService;
  requests: ParkingRequestService;
}

export function registerParkingRoutes(
  app: FastifyInstance,
  services: ParkingRouteServices,
  auth: AuthService,
): void {
  const { account, requests } = services;
  const userOf = (authorization: string | undefined) => auth.authenticate(authorization).user;
  const read = limited(RATE_LIMITS.parkingRead);
  const write = limited(RATE_LIMITS.parkingWrite);

  app.get('/parking/overview', read, async (request) => ok(account.overview(userOf(request.headers.authorization))));

  app.get('/parking/status', read, async (request) => ok(account.status(userOf(request.headers.authorization))));

  // ---------- 계정 (주차 관리자) ----------

  app.put('/parking/account', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(account.push(user, parseInput(parkingAccountPushSchema, request.body)));
  });

  app.post('/parking/account/expire', write, async (request) =>
    ok(account.expire(userOf(request.headers.authorization))),
  );

  app.delete('/parking/account', write, async (request) => ok(account.release(userOf(request.headers.authorization))));

  // ---------- 신청 ----------

  app.post('/parking/requests', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(requests.create(user, parseInput(parkingRequestCreateSchema, request.body)));
  });

  app.get('/parking/requests/mine', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(requests.mine(user, parseInput(parkingMineQuerySchema, request.query).page));
  });

  app.post('/parking/requests/cancel', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(requests.cancel(user, parseInput(parkingRequestRefSchema, request.body).id));
  });

  // ---------- 승인·반려 (주차 관리자) ----------

  app.get('/parking/requests', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(requests.list(user, parseInput(parkingAdminQuerySchema, request.query)));
  });

  app.get('/parking/requests/item', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(requests.item(user, parseInput(parkingRequestRefSchema, request.query).id));
  });

  const refOf = (body: unknown): string => parseInput(parkingRequestRefSchema, body).id;

  app.post('/parking/requests/claim', write, async (request) =>
    ok(requests.claim(userOf(request.headers.authorization), refOf(request.body))),
  );

  app.post('/parking/requests/release', write, async (request) =>
    ok(requests.release(userOf(request.headers.authorization), refOf(request.body))),
  );

  // ---------- 적용 취소 (주차 관리자) ----------

  app.post('/parking/requests/revoke/claim', write, async (request) =>
    ok(requests.claimRevoke(userOf(request.headers.authorization), refOf(request.body))),
  );

  app.post('/parking/requests/revoke/release', write, async (request) =>
    ok(requests.releaseRevoke(userOf(request.headers.authorization), refOf(request.body))),
  );

  app.post('/parking/requests/revoke', write, async (request) =>
    ok(requests.revoke(userOf(request.headers.authorization), refOf(request.body))),
  );

  app.post('/parking/requests/approve', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(requests.approve(user, parseInput(parkingApproveSchema, request.body)));
  });

  app.post('/parking/requests/reject', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(requests.reject(user, parseInput(parkingRejectSchema, request.body)));
  });
}
