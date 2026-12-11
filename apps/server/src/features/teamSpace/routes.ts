import {
  boardCommentSchema,
  boardPageQuerySchema,
  boardPostSchema,
  scheduleEntrySchema,
  scheduleMonthQuerySchema,
  type TeamSpaceOverviewDto,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { UserRecord } from '../auth/userRepository.js';
import { viewerOf } from './access.js';
import type { BoardService } from './boardService.js';
import type { ScheduleService } from './scheduleService.js';

const idParamsSchema = z.object({ id: z.string().min(1) });
const commentParamsSchema = z.object({ id: z.string().min(1), commentId: z.string().min(1) });

export interface TeamSpaceRouteServices {
  board: BoardService;
  schedule: ScheduleService;
}

function overviewOf(services: TeamSpaceRouteServices, user: UserRecord): TeamSpaceOverviewDto {
  const viewer = viewerOf(user);
  return {
    board: services.board.counts(viewer),
    schedule: { newEntries: services.schedule.newEntries(viewer) },
  };
}

export function registerTeamSpaceRoutes(
  app: FastifyInstance,
  services: TeamSpaceRouteServices,
  auth: AuthService,
): void {
  const { board, schedule } = services;
  const userOf = (authorization: string | undefined) => auth.authenticate(authorization).user;
  const idOf = (params: unknown): string => parseInput(idParamsSchema, params).id;
  const read = limited(RATE_LIMITS.teamSpaceRead);
  const write = limited(RATE_LIMITS.teamSpaceWrite);

  app.get('/team-space/overview', read, async (request) =>
    ok(overviewOf(services, userOf(request.headers.authorization))),
  );

  // ---------- 게시판 ----------

  app.get('/board/posts', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(board.page(user, parseInput(boardPageQuerySchema, request.query).page));
  });

  app.get('/board/posts/:id', read, async (request) =>
    ok(board.open(userOf(request.headers.authorization), idOf(request.params))),
  );

  app.post('/board/posts', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(board.create(user, parseInput(boardPostSchema, request.body)));
  });

  app.put('/board/posts/:id', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(board.update(user, idOf(request.params), parseInput(boardPostSchema, request.body)));
  });

  app.delete('/board/posts/:id', write, async (request) =>
    ok(board.remove(userOf(request.headers.authorization), idOf(request.params))),
  );

  app.post('/board/posts/:id/comments', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(board.addComment(user, idOf(request.params), parseInput(boardCommentSchema, request.body)));
  });

  app.delete('/board/posts/:id/comments/:commentId', write, async (request) => {
    const user = userOf(request.headers.authorization);
    const { id, commentId } = parseInput(commentParamsSchema, request.params);
    return ok(board.removeComment(user, id, commentId));
  });

  // ---------- 일정 ----------

  app.get('/schedule', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(schedule.month(user, parseInput(scheduleMonthQuerySchema, request.query).month));
  });

  app.post('/schedule', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(schedule.create(user, parseInput(scheduleEntrySchema, request.body)));
  });

  app.post('/schedule/seen', write, async (request) => ok(schedule.markSeen(userOf(request.headers.authorization))));

  app.put('/schedule/:id', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(schedule.update(user, idOf(request.params), parseInput(scheduleEntrySchema, request.body)));
  });

  app.delete('/schedule/:id', write, async (request) =>
    ok(schedule.remove(userOf(request.headers.authorization), idOf(request.params))),
  );
}
