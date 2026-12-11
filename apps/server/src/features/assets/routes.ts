import {
  assetConfirmSchema,
  assetItemSchema,
  assetMemberSchema,
  assetOptionsSchema,
  welfareSlackTokenSchema,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import type { TeamSlackService } from '../welfare/slackService.js';
import type { AssetCollectionService } from './collectionService.js';
import type { AssetListService } from './listService.js';

/** 서명은 점 좌표가 많아 기본 본문 한도(32KB)로는 모자란다. 확인 라우트만 늘린다. */
const CONFIRM_BODY_LIMIT_BYTES = 512 * 1024;
const idParamsSchema = z.object({ id: z.string().min(1) });

export interface AssetRouteServices {
  list: AssetListService;
  collection: AssetCollectionService;
  slack: TeamSlackService;
}

export function registerAssetRoutes(
  app: FastifyInstance,
  services: AssetRouteServices,
  auth: AuthService,
): void {
  const { list, collection, slack } = services;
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

  app.get('/assets/signature', read, async (request) =>
    ok(collection.signature(userOf(request.headers.authorization))),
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
    ok(collection.send(userOf(request.headers.authorization))),
  );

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
