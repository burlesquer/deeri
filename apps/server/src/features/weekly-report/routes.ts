import {
  autoCollectionSchema,
  collectionDeadlineSchema,
  weeklyReportCollectionRequestSchema,
  weeklyReportCompileKindSchema,
  weeklyReportCompileProjectSchema,
  weeklyReportCompileSummarySchema,
  weeklyReportEntrySchema,
  weeklyReportImportSchema,
  weeklyReportKindsSchema,
  weeklyReportMemberQuerySchema,
  weeklyReportProjectsSchema,
  weeklyReportSignSchema,
  weeklyReportWeekQuerySchema,
  welfareSlackTokenSchema,
} from '@deeri/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import { collectionLedgerParamsSchema } from '../collections/params.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { TeamSlackService } from '../welfare/slackService.js';
import type { WeeklyReportCollectionService } from './collectionService.js';
import type { WeeklyReportCollectService } from './collectService.js';
import type { WeeklyReportCompileService } from './compileService.js';
import type { WeeklyReportEntryService } from './entryService.js';
import type { WeeklyReportOptionsService } from './optionsService.js';

/** 서명은 점 좌표가 많아 기본 본문 한도(32KB)로는 모자란다. */
const SIGN_BODY_LIMIT_BYTES = 512 * 1024;
/** 관리자가 정리한 글은 한글 20000자 두 칸(약 120KB)이라 기본 본문 한도를 넘는다. */
const COMPILE_BODY_LIMIT_BYTES = 256 * 1024;
const idParamsSchema = z.object({ id: z.string().min(1) });
const collectionMemberParamsSchema = z.object({ id: z.string().min(1), userId: z.string().min(1) });

export interface WeeklyReportRouteServices {
  entries: WeeklyReportEntryService;
  collect: WeeklyReportCollectService;
  collection: WeeklyReportCollectionService;
  compile: WeeklyReportCompileService;
  options: WeeklyReportOptionsService;
  slack: TeamSlackService;
}

type UserOf = (request: FastifyRequest) => UserRecord;
const idOf = (request: FastifyRequest): string => parseInput(idParamsSchema, request.params).id;
const weekOf = (request: FastifyRequest): string | undefined => parseInput(weeklyReportWeekQuerySchema, request.query).week;

export function registerWeeklyReportRoutes(app: FastifyInstance, services: WeeklyReportRouteServices, auth: AuthService): void {
  const userOf: UserOf = (request) => auth.authenticate(request.headers.authorization).user;
  registerMemberRoutes(app, services, userOf);
  registerCollectRoutes(app, services, userOf);
  registerCollectionRoutes(app, services, userOf);
  registerSettingsRoutes(app, services, userOf);
}

/** 작성과 현황: 팀원 누구나 */
function registerMemberRoutes(app: FastifyInstance, { entries }: WeeklyReportRouteServices, userOf: UserOf): void {
  const read = limited(RATE_LIMITS.weeklyReportRead);
  const write = limited(RATE_LIMITS.weeklyReportWrite);

  app.get('/weekly-report/overview', read, async (request) => ok(entries.overview(userOf(request))));
  app.get('/weekly-report/mine', read, async (request) => ok(entries.mine(userOf(request), weekOf(request))));
  app.get('/weekly-report/previous', read, async (request) => ok(entries.previous(userOf(request), weekOf(request))));
  app.get('/weekly-report/signature', read, async (request) => ok(entries.signature(userOf(request), weekOf(request))));
  app.get('/weekly-report/status', read, async (request) => ok(entries.status(userOf(request), weekOf(request))));

  app.post('/weekly-report/entries', write, async (request) => {
    const user = userOf(request);
    return ok(entries.create(user, parseInput(weeklyReportEntrySchema, request.body), weekOf(request)));
  });
  app.put('/weekly-report/entries/:id', write, async (request) => {
    const user = userOf(request);
    return ok(entries.update(user, idOf(request), parseInput(weeklyReportEntrySchema, request.body)));
  });
  app.delete('/weekly-report/entries/:id', write, async (request) => ok(entries.remove(userOf(request), idOf(request))));
  app.post('/weekly-report/import', write, async (request) => {
    const user = userOf(request);
    return ok(entries.importPrevious(user, parseInput(weeklyReportImportSchema, request.body), weekOf(request)));
  });
  app.post(
    '/weekly-report/sign',
    { bodyLimit: SIGN_BODY_LIMIT_BYTES, ...limited(RATE_LIMITS.weeklyReportSign) },
    async (request) => {
      const user = userOf(request);
      return ok(entries.sign(user, parseInput(weeklyReportSignSchema, request.body), weekOf(request)));
    },
  );
}

/** 취합, 정리, 엑셀: 주간보고서 관리자만 (서비스가 확인한다) */
function registerCollectRoutes(app: FastifyInstance, { collect, compile }: WeeklyReportRouteServices, userOf: UserOf): void {
  const read = limited(RATE_LIMITS.weeklyReportRead);
  const write = limited(RATE_LIMITS.weeklyReportWrite);
  const writeLong = { bodyLimit: COMPILE_BODY_LIMIT_BYTES, ...write };
  const ledger = limited(RATE_LIMITS.weeklyReportLedger);

  app.get('/weekly-report/admin/team', read, async (request) => ok(collect.team(userOf(request), weekOf(request))));
  app.get('/weekly-report/admin/member', read, async (request) => {
    const manager = userOf(request);
    return ok(collect.member(manager, parseInput(weeklyReportMemberQuerySchema, request.query)));
  });

  app.get('/weekly-report/admin/compile', read, async (request) => ok(compile.view(userOf(request), weekOf(request))));
  app.put('/weekly-report/admin/compile/project', writeLong, async (request) => {
    const manager = userOf(request);
    return ok(compile.saveProject(manager, parseInput(weeklyReportCompileProjectSchema, request.body)));
  });
  app.put('/weekly-report/admin/compile/summary', writeLong, async (request) => {
    const manager = userOf(request);
    return ok(compile.saveSummary(manager, parseInput(weeklyReportCompileSummarySchema, request.body)));
  });
  app.put('/weekly-report/admin/compile/kind', write, async (request) => {
    const manager = userOf(request);
    return ok(compile.setKind(manager, parseInput(weeklyReportCompileKindSchema, request.body)));
  });

  app.get('/weekly-report/admin/ledger/detail', ledger, async (request) =>
    ok(await collect.detailLedger(userOf(request), weekOf(request))),
  );
  app.get('/weekly-report/admin/ledger/final', ledger, async (request) =>
    ok(await collect.finalLedger(userOf(request), weekOf(request))),
  );
}

/** 취합 하나하나의 관리: 주간보고서 관리자만 (서비스가 확인한다) */
function registerCollectionRoutes(app: FastifyInstance, { collection }: WeeklyReportRouteServices, userOf: UserOf): void {
  const base = '/weekly-report/admin/collections';
  const read = limited(RATE_LIMITS.weeklyReportRead);
  const change = limited(RATE_LIMITS.weeklyReportCollection);

  app.get(base, read, async (request) => ok(collection.list(userOf(request))));
  app.get('/weekly-report/admin/auto-collection', read, async (request) => ok(collection.autoOf(userOf(request))));
  app.put('/weekly-report/admin/auto-collection', change, async (request) =>
    ok(collection.saveAuto(userOf(request), parseInput(autoCollectionSchema, request.body))),
  );
  app.get(`${base}/:id`, read, async (request) => ok(collection.detail(userOf(request), idOf(request))));
  app.get(`${base}/:id/members/:userId`, read, async (request) => {
    const manager = userOf(request);
    const { id, userId } = parseInput(collectionMemberParamsSchema, request.params);
    return ok(collection.member(manager, id, userId));
  });
  app.get(`${base}/:id/ledger/:kind`, limited(RATE_LIMITS.weeklyReportLedger), async (request) => {
    const manager = userOf(request);
    const { id, kind } = parseInput(collectionLedgerParamsSchema, request.params);
    return ok(await collection.ledger(manager, id, kind));
  });
  app.post(base, change, async (request) => {
    const manager = userOf(request);
    return ok(collection.request(manager, parseInput(weeklyReportCollectionRequestSchema, request.body)));
  });
  app.put(`${base}/:id/deadline`, change, async (request) => {
    const manager = userOf(request);
    const { deadline } = parseInput(collectionDeadlineSchema, request.body);
    return ok(collection.changeDeadline(manager, idOf(request), deadline));
  });
  app.post(`${base}/:id/recall`, change, async (request) => ok(collection.recall(userOf(request), idOf(request))));
}

/** 관리자 설정: 주간보고서 관리자만 (서비스가 확인한다) */
function registerSettingsRoutes(app: FastifyInstance, { options, slack }: WeeklyReportRouteServices, userOf: UserOf): void {
  const read = limited(RATE_LIMITS.weeklyReportRead);
  const write = limited(RATE_LIMITS.weeklyReportWrite);

  app.get('/weekly-report/admin/options', read, async (request) => ok(options.options(userOf(request))));
  app.put('/weekly-report/admin/projects', write, async (request) => {
    const manager = userOf(request);
    return ok(options.saveProjects(manager, parseInput(weeklyReportProjectsSchema, request.body)));
  });
  app.put('/weekly-report/admin/kinds', write, async (request) => {
    const manager = userOf(request);
    return ok(options.saveKinds(manager, parseInput(weeklyReportKindsSchema, request.body)));
  });

  app.get('/weekly-report/admin/slack', read, async (request) => ok(slack.describe(userOf(request))));
  app.put('/weekly-report/admin/slack', limited(RATE_LIMITS.weeklyReportSlackToken), async (request) => {
    const manager = userOf(request);
    const { botToken } = parseInput(welfareSlackTokenSchema, request.body);
    return ok(await slack.register(manager, botToken));
  });
  app.delete('/weekly-report/admin/slack', write, async (request) => ok(slack.remove(userOf(request))));
}
