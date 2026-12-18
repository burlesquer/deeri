import {
  assetConfirmSchema,
  assetItemSchema,
  assetMemberSchema,
  assetOptionsSchema,
  assetSignatureQuerySchema,
  autoCollectionSchema,
  collectionDeadlineSchema,
  collectionRequestSchema,
  welfareSlackTokenSchema,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import { collectionLedgerParamsSchema } from '../collections/params.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { TeamSlackService } from '../welfare/slackService.js';
import type { AssetCollectionService } from './collectionService.js';
import type { AssetListService } from './listService.js';
import type { AssetManagementService } from './managementService.js';

/** 서명은 점 좌표가 많아 기본 본문 한도(32KB)로는 모자란다. 확인 라우트만 늘린다. */
const CONFIRM_BODY_LIMIT_BYTES = 512 * 1024;
const idParamsSchema = z.object({ id: z.string().min(1) });
const collectionMemberParamsSchema = z.object({ id: z.string().min(1), userId: z.string().min(1) });

export interface AssetRouteServices {
  list: AssetListService;
  collection: AssetCollectionService;
  management: AssetManagementService;
  slack: TeamSlackService;
}

/** 취합 하나하나의 관리: 자산 관리자만 (서비스가 확인한다) */
function registerCollectionRoutes(
  app: FastifyInstance,
  management: AssetManagementService,
  userOf: (authorization: string | undefined) => UserRecord,
): void {
  const base = '/assets/admin/collections';
  const read = limited(RATE_LIMITS.assetRead);
  const change = limited(RATE_LIMITS.assetCollection);
  const idOf = (params: unknown): string => parseInput(idParamsSchema, params).id;

  app.get(base, read, async (request) => ok(management.list(userOf(request.headers.authorization))));
  app.get('/assets/admin/auto-collection', read, async (request) => ok(management.autoOf(userOf(request.headers.authorization))));
  app.put('/assets/admin/auto-collection', change, async (request) => {
    const manager = userOf(request.headers.authorization);
    return ok(management.saveAuto(manager, parseInput(autoCollectionSchema, request.body)));
  });
  app.get(`${base}/:id`, read, async (request) =>
    ok(management.detail(userOf(request.headers.authorization), idOf(request.params))),
  );
  app.get(`${base}/:id/members/:userId`, read, async (request) => {
    const manager = userOf(request.headers.authorization);
    const { id, userId } = parseInput(collectionMemberParamsSchema, request.params);
    return ok(management.member(manager, id, userId));
  });
  app.get(`${base}/:id/ledger/:kind`, limited(RATE_LIMITS.assetLedger), async (request) => {
    const manager = userOf(request.headers.authorization);
    const { id, kind } = parseInput(collectionLedgerParamsSchema, request.params);
    return ok(await management.ledger(manager, id, kind));
  });
  app.post(base, change, async (request) => {
    const manager = userOf(request.headers.authorization);
    return ok(management.request(manager, parseInput(collectionRequestSchema, request.body)));
  });
  app.put(`${base}/:id/deadline`, change, async (request) => {
    const manager = userOf(request.headers.authorization);
    const { deadline } = parseInput(collectionDeadlineSchema, request.body);
    return ok(management.changeDeadline(manager, idOf(request.params), deadline));
  });
  app.post(`${base}/:id/recall`, change, async (request) =>
    ok(management.recall(userOf(request.headers.authorization), idOf(request.params))),
  );
}

export function registerAssetRoutes(
  app: FastifyInstance,
  services: AssetRouteServices,
  auth: AuthService,
): void {
  const { list, collection, management, slack } = services;
  const userOf = (authorization: string | undefined) => auth.authenticate(authorization).user;
  const idOf = (params: unknown): string => parseInput(idParamsSchema, params).id;
  const read = limited(RATE_LIMITS.assetRead);
  const write = limited(RATE_LIMITS.assetWrite);

  app.get('/assets/overview', read, async (request) =>
    ok(collection.overview(userOf(request.headers.authorization))),
  );

  // ---------- 드롭다운 목록 ----------

  app.get('/assets/options', read, async (request) =>
    ok(list.options(userOf(request.headers.authorization))),
  );

  app.put('/assets/options', write, async (request) => {
    const manager = userOf(request.headers.authorization);
    return ok(list.updateOptions(manager, parseInput(assetOptionsSchema, request.body)));
  });

  // ---------- 자산 ----------

  app.get('/assets/mine', read, async (request) => ok(list.mine(userOf(request.headers.authorization))));

  app.post('/assets/items', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(list.createItem(user, parseInput(assetItemSchema, request.body)));
  });

  app.put('/assets/items/:id', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(list.updateItem(user, idOf(request.params), parseInput(assetItemSchema, request.body)));
  });

  app.delete('/assets/items/:id', write, async (request) =>
    ok(list.deleteItem(userOf(request.headers.authorization), idOf(request.params))),
  );

  // ---------- 서명 ----------

  app.post(
    '/assets/confirm',
    { bodyLimit: CONFIRM_BODY_LIMIT_BYTES, ...limited(RATE_LIMITS.assetConfirm) },
    async (request) => {
      const user = userOf(request.headers.authorization);
      return ok(collection.confirm(user, parseInput(assetConfirmSchema, request.body)));
    },
  );

  app.get('/assets/signature', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(collection.signature(user, parseInput(assetSignatureQuerySchema, request.query).collectionId));
  });

  app.get('/assets/collections', read, async (request) =>
    ok(collection.mine(userOf(request.headers.authorization))),
  );

  app.get('/assets/collections/:id', read, async (request) =>
    ok(collection.mySheet(userOf(request.headers.authorization), idOf(request.params))),
  );

  // ---------- 자산 관리자 ----------

  app.get('/assets/admin/team', read, async (request) =>
    ok(collection.team(userOf(request.headers.authorization))),
  );

  app.get('/assets/admin/member', read, async (request) => {
    const manager = userOf(request.headers.authorization);
    const { userId } = parseInput(assetMemberSchema, request.query);
    return ok(collection.member(manager, userId));
  });

  app.post('/assets/admin/collection', limited(RATE_LIMITS.assetCollection), async (request) =>
    ok(management.send(userOf(request.headers.authorization))),
  );

  registerCollectionRoutes(app, management, userOf);

  app.get('/assets/admin/ledger', limited(RATE_LIMITS.assetLedger), async (request) =>
    ok(await collection.ledger(userOf(request.headers.authorization))),
  );

  app.get('/assets/admin/slack', read, async (request) =>
    ok(slack.describe(userOf(request.headers.authorization))),
  );

  app.put('/assets/admin/slack', limited(RATE_LIMITS.assetSlackToken), async (request) => {
    const manager = userOf(request.headers.authorization);
    const { botToken } = parseInput(welfareSlackTokenSchema, request.body);
    return ok(await slack.register(manager, botToken));
  });

  app.delete('/assets/admin/slack', write, async (request) =>
    ok(slack.remove(userOf(request.headers.authorization))),
  );
}
