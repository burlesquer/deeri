import {
  autoCollectionSchema,
  collectionDeadlineSchema,
  WELFARE_LIMITS,
  welfareAlarmsSchema,
  welfareCaptureUploadSchema,
  welfareCollectFailureSchema,
  welfareCollectionRequestSchema,
  welfareCollectUploadSchema,
  welfareCreditSchema,
  welfareMonthQuerySchema,
  welfarePrevBalanceSchema,
  welfareSignSchema,
  welfareSlackTokenSchema,
  welfareTransactionsQuerySchema,
  welfareVerifiedReportSchema,
} from '@deeri/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../../lib/envelope.js';
import { limited, RATE_LIMITS } from '../../lib/rateLimits.js';
import { parseInput } from '../../lib/validate.js';
import type { AuthService } from '../auth/service.js';
import { collectionLedgerParamsSchema } from '../collections/params.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { WelfareAccountService } from './accountService.js';
import type { WelfareAdminService } from './adminService.js';
import type { WelfareCollectService } from './collectService.js';
import type { WelfareManagementService } from './managementService.js';
import type { WelfareService } from './service.js';
import type { WelfareSlackService } from './slackService.js';

/** 서명은 점 좌표가 많아 기본 본문 한도(32KB)로는 모자란다. 이 라우트만 늘린다. */
const SIGN_BODY_LIMIT_BYTES = 512 * 1024;
/** 한 달 내역은 최대 3,000건이다. */
const COLLECT_BODY_LIMIT_BYTES = 1024 * 1024;
/** 캡처는 base64 한도에 JSON 껍데기만큼 여유를 둔다. */
const CAPTURE_BODY_LIMIT_BYTES = WELFARE_LIMITS.captureBase64Max + 64 * 1024;
const userIdParamsSchema = z.object({ userId: z.string().min(1) });
const collectionParamsSchema = z.object({ id: z.string().min(1).max(200) });
const collectionMemberParamsSchema = collectionParamsSchema.extend({ userId: z.string().min(1).max(200) });

export interface WelfareRouteServices {
  welfare: WelfareService;
  account: WelfareAccountService;
  collect: WelfareCollectService;
  admin: WelfareAdminService;
  management: WelfareManagementService;
  slack: WelfareSlackService;
}

function registerCollectionRoutes(
  app: FastifyInstance,
  management: WelfareManagementService,
  userOf: (authorization: string | undefined) => UserRecord,
): void {
  const base = '/welfare/admin/collections';
  const read = limited(RATE_LIMITS.welfareRead);
  const change = limited(RATE_LIMITS.welfareCollection);
  const idOf = (params: unknown): string => parseInput(collectionParamsSchema, params).id;

  app.get(base, read, async (request) => ok(management.list(userOf(request.headers.authorization))));
  app.get('/welfare/admin/auto-collection', read, async (request) => ok(management.autoOf(userOf(request.headers.authorization))));
  app.put('/welfare/admin/auto-collection', change, async (request) => {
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
  app.get(`${base}/:id/ledger/:kind`, limited(RATE_LIMITS.welfareLedger), async (request) => {
    const manager = userOf(request.headers.authorization);
    const { id, kind } = parseInput(collectionLedgerParamsSchema, request.params);
    return ok(await management.ledger(manager, id, kind));
  });
  app.post(base, change, async (request) => {
    const manager = userOf(request.headers.authorization);
    return ok(management.request(manager, parseInput(welfareCollectionRequestSchema, request.body)));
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

export function registerWelfareRoutes(
  app: FastifyInstance,
  services: WelfareRouteServices,
  auth: AuthService,
): void {
  const { welfare, account, collect, admin, management, slack } = services;
  const userOf = (authorization: string | undefined) => auth.authenticate(authorization).user;
  const monthOf = (query: unknown): string => parseInput(welfareMonthQuerySchema, query).month;
  const read = limited(RATE_LIMITS.welfareRead);
  const write = limited(RATE_LIMITS.welfareWrite);

  app.get('/welfare/overview', read, async (request) =>
    ok(welfare.overview(userOf(request.headers.authorization))),
  );

  // ---------- 계정: 인증은 PC가 하고, 서버는 결과만 받는다 ----------

  app.get('/welfare/account', read, async (request) =>
    ok(account.describe(userOf(request.headers.authorization))),
  );

  app.post('/welfare/account/verified', limited(RATE_LIMITS.welfareReport), async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(account.reportVerified(user, parseInput(welfareVerifiedReportSchema, request.body)));
  });

  // 인증 해제. 이 PC에 저장한 우리카드 계정은 데스크톱이 지운다.
  app.delete('/welfare/account', write, async (request) =>
    ok(account.unverify(userOf(request.headers.authorization))),
  );

  // ---------- 수집 (PC -> 서버) ----------

  app.get('/welfare/collect/plan', read, async (request) =>
    ok(collect.plan(userOf(request.headers.authorization))),
  );

  app.post(
    '/welfare/collect',
    { bodyLimit: COLLECT_BODY_LIMIT_BYTES, ...limited(RATE_LIMITS.welfareCollect) },
    async (request) => {
      const user = userOf(request.headers.authorization);
      return ok(collect.upload(user, parseInput(welfareCollectUploadSchema, request.body)));
    },
  );

  app.post(
    '/welfare/collect/capture',
    { bodyLimit: CAPTURE_BODY_LIMIT_BYTES, ...limited(RATE_LIMITS.welfareCaptureUpload) },
    async (request) => {
      const user = userOf(request.headers.authorization);
      collect.uploadCapture(user, parseInput(welfareCaptureUploadSchema, request.body));
      return ok({ ok: true as const });
    },
  );

  app.post('/welfare/collect/failure', limited(RATE_LIMITS.welfareReport), async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(account.reportFailure(user, parseInput(welfareCollectFailureSchema, request.body)));
  });

  // ---------- 사용내역·알림 ----------

  app.get('/welfare/transactions', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(welfare.transactions(user, parseInput(welfareTransactionsQuerySchema, request.query)));
  });

  app.post('/welfare/transactions/ack', write, async (request) => {
    welfare.acknowledge(userOf(request.headers.authorization));
    return ok({ ok: true as const });
  });

  app.get('/welfare/summary', read, async (request) =>
    ok(welfare.summary(userOf(request.headers.authorization))),
  );

  app.get('/welfare/calendar', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(welfare.calendar(user, monthOf(request.query)));
  });

  app.get('/welfare/captures', read, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(welfare.capture(user, monthOf(request.query)));
  });

  app.get('/welfare/captures/image', limited(RATE_LIMITS.welfareCaptureImage), async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(welfare.captureImage(user, monthOf(request.query)));
  });

  app.post(
    '/welfare/captures/sign',
    { bodyLimit: SIGN_BODY_LIMIT_BYTES, ...limited(RATE_LIMITS.welfareSign) },
    async (request) => {
      const user = userOf(request.headers.authorization);
      const month = monthOf(request.query);
      return ok(welfare.sign(user, month, parseInput(welfareSignSchema, request.body)));
    },
  );

  app.get('/welfare/alarms', read, async (request) =>
    ok(welfare.alarms(userOf(request.headers.authorization))),
  );

  app.put('/welfare/alarms', write, async (request) => {
    const user = userOf(request.headers.authorization);
    return ok(welfare.updateAlarms(user, parseInput(welfareAlarmsSchema, request.body)));
  });

  // ---------- 복후비 관리자 ----------

  app.get('/welfare/admin/members', read, async (request) =>
    ok(admin.members(userOf(request.headers.authorization))),
  );

  app.put(
    '/welfare/admin/members/:userId/prev-balance',
    limited(RATE_LIMITS.welfareAdminWrite),
    async (request) => {
      const manager = userOf(request.headers.authorization);
      const { userId } = parseInput(userIdParamsSchema, request.params);
      const { amount } = parseInput(welfarePrevBalanceSchema, request.body);
      return ok(admin.setPrevBalance(manager, userId, amount));
    },
  );

  app.post('/welfare/admin/prev-balances/zero', limited(RATE_LIMITS.welfareAdminWrite), async (request) =>
    ok(admin.zeroPrevBalances(userOf(request.headers.authorization))),
  );

  app.get('/welfare/admin/credit', read, async (request) =>
    ok(admin.credit(userOf(request.headers.authorization))),
  );

  app.put('/welfare/admin/credit', limited(RATE_LIMITS.welfareAdminWrite), async (request) => {
    const manager = userOf(request.headers.authorization);
    const { monthlyCredit } = parseInput(welfareCreditSchema, request.body);
    return ok(admin.setCredit(manager, monthlyCredit));
  });

  app.get('/welfare/admin/collect-status', read, async (request) =>
    ok(admin.collectStatus(userOf(request.headers.authorization))),
  );

  registerCollectionRoutes(app, management, userOf);

  app.get('/welfare/admin/ledger/status', read, async (request) =>
    ok(admin.ledgerStatus(userOf(request.headers.authorization), monthOf(request.query))),
  );

  app.get('/welfare/admin/ledger', limited(RATE_LIMITS.welfareLedger), async (request) => {
    const manager = userOf(request.headers.authorization);
    return ok(await admin.ledger(manager, monthOf(request.query)));
  });

  app.get('/welfare/admin/slack', read, async (request) =>
    ok(slack.describe(userOf(request.headers.authorization))),
  );

  app.put('/welfare/admin/slack', limited(RATE_LIMITS.welfareSlackToken), async (request) => {
    const manager = userOf(request.headers.authorization);
    const { botToken } = parseInput(welfareSlackTokenSchema, request.body);
    return ok(await slack.register(manager, botToken));
  });

  app.delete('/welfare/admin/slack', write, async (request) =>
    ok(slack.remove(userOf(request.headers.authorization))),
  );
}
