import {
  adminTransferSchema,
  assetManagerAssignSchema,
  joinDecisionSchema,
  parkingManagerAssignSchema,
  teamLeaveSchema,
  teamCreateSchema,
  teamJoinSchema,
  teamSearchQuerySchema,
  teamUpdateSchema,
  weeklyReportManagerAssignSchema,
  welfareManagerAssignSchema,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { ok } from '../../lib/envelope.js';
import { parseInput } from '../../lib/validate.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import type { AuthService } from '../auth/service.js';
import type { JoinRequestService } from './joinRequestService.js';
import type { TeamService } from './service.js';

export function registerTeamRoutes(
  app: FastifyInstance,
  teams: TeamService,
  joinRequests: JoinRequestService,
  auth: AuthService,
): void {
  app.get('/teams/search', limited(RATE_LIMITS.teamSearch), async (request) => {
    auth.authenticate(request.headers.authorization);
    return ok(teams.search(parseInput(teamSearchQuerySchema, request.query)));
  });

  app.get('/teams/mine', async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(teams.getMine(user));
  });

  app.put('/teams/mine', limited(RATE_LIMITS.teamUpdate), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(teams.update(user, parseInput(teamUpdateSchema, request.body)));
  });

  app.post('/teams/join', limited(RATE_LIMITS.teamJoin), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(joinRequests.request(user, parseInput(teamJoinSchema, request.body)));
  });

  app.post('/teams/join/cancel', limited(RATE_LIMITS.teamJoinCancel), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(joinRequests.cancel(user));
  });

  const decisionLimit = limited(RATE_LIMITS.teamJoinDecision);
  app.post('/teams/mine/requests/approve', decisionLimit, async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    const { userId } = parseInput(joinDecisionSchema, request.body);
    return ok(joinRequests.approve(user, userId));
  });

  app.post('/teams/mine/requests/reject', decisionLimit, async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    const { userId } = parseInput(joinDecisionSchema, request.body);
    return ok(joinRequests.reject(user, userId));
  });

  app.post('/teams/mine/leave', limited(RATE_LIMITS.teamLeave), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    // 본문 없이 보내도(팀원이 나갈 때) 받아 준다.
    return ok(teams.leave(user, parseInput(teamLeaveSchema, request.body ?? {})));
  });

  app.post('/teams/create', limited(RATE_LIMITS.teamCreate), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    return ok(teams.create(user, parseInput(teamCreateSchema, request.body)));
  });

  app.post('/teams/mine/transfer', async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    const { userId } = parseInput(adminTransferSchema, request.body);
    return ok(teams.transferAdmin(user, userId));
  });

  app.post('/teams/mine/welfare-manager', limited(RATE_LIMITS.teamWelfareManager), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    const { userId } = parseInput(welfareManagerAssignSchema, request.body);
    return ok(teams.assignWelfareManager(user, userId));
  });

  app.post('/teams/mine/asset-manager', limited(RATE_LIMITS.teamAssetManager), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    const { userId } = parseInput(assetManagerAssignSchema, request.body);
    return ok(teams.assignAssetManager(user, userId));
  });

  app.post('/teams/mine/parking-manager', limited(RATE_LIMITS.teamParkingManager), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    const { userId } = parseInput(parkingManagerAssignSchema, request.body);
    return ok(teams.assignParkingManager(user, userId));
  });

  app.post('/teams/mine/weekly-report-manager', limited(RATE_LIMITS.teamWeeklyReportManager), async (request) => {
    const { user } = auth.authenticate(request.headers.authorization);
    const { userId } = parseInput(weeklyReportManagerAssignSchema, request.body);
    return ok(teams.assignWeeklyReportManager(user, userId));
  });
}
