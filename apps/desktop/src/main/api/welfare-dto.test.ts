import type {
  WelfareAccountDto,
  WelfareAdminMembersDto,
  WelfareAlarmsDto,
  WelfareCalendarDto,
  WelfareCaptureDto,
  WelfareCaptureImageDto,
  WelfareCreditDto,
  WelfareLedgerDto,
  WelfareLedgerStatusDto,
  WelfareOverviewDto,
  WelfareCollectPlanDto,
  WelfareCollectResultDto,
  WelfareCollectStatusDto,
  WelfareSlackDto,
  WelfareSummaryDto,
  WelfareTransactionDto,
  WelfareTransactionsDto,
} from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { teamDtoSchema, userDtoSchema } from './dto';
import {
  welfareAccountDtoSchema,
  welfareAdminMembersDtoSchema,
  welfareAlarmsDtoSchema,
  welfareCalendarDtoSchema,
  welfareCaptureDtoSchema,
  welfareCaptureImageDtoSchema,
  welfareCreditDtoSchema,
  welfareLedgerDtoSchema,
  welfareLedgerStatusDtoSchema,
  welfareOverviewDtoSchema,
  welfareCollectionMemberDtoSchema,
  welfareCollectPlanDtoSchema,
  welfareCollectResultDtoSchema,
  welfareCollectStatusDtoSchema,
  welfareSlackDtoSchema,
  welfareSummaryDtoSchema,
  welfareTransactionsDtoSchema,
} from './welfare-dto';

const AT = '2026-12-09T01:30:00.000Z';
const CHARACTER = { body: 1, hat: 2, face: 0, neck: 1 };
const TX: WelfareTransactionDto = { id: '12345678-2026-12-08', date: '2026-12-08', merchant: '김밥천국', amount: 8500, category: null };

const COLLECTION = { id: 'c1', scope: '2026-11', requestedAt: AT, deadline: AT, state: 'active' as const, open: true, total: 3, signed: 1 };

describe('welfare response schemas', () => {
  it('parses the account in each state', () => {
    const none: WelfareAccountDto = { status: 'none', loginFailures: 0, verified: null, lastFailure: null };
    const failed: WelfareAccountDto = {
      status: 'none',
      loginFailures: 1,
      verified: null,
      lastFailure: { reason: 'LOGIN_FAILED', message: '아이디 또는 비밀번호가 맞지 않습니다.', at: AT },
    };
    const reverifying: WelfareAccountDto = {
      status: 'verifying',
      loginFailures: 0,
      verified: { cardLoginIdMasked: 'de****', cardSuffix: '3456', cardNumberMasked: '1234-****-****-3456', verifiedAt: AT },
      lastFailure: null,
    };

    const blocked: WelfareAccountDto = {
      status: 'blocked',
      loginFailures: 3,
      verified: { cardLoginIdMasked: 'de****', cardSuffix: '3456', cardNumberMasked: '1234-****-****-3456', verifiedAt: AT },
      lastFailure: null,
    };

    for (const sample of [none, failed, reverifying, blocked]) {
      expect(welfareAccountDtoSchema.parse(sample)).toEqual(sample);
    }
  });

  it('rejects an account with an unknown status or failure reason', () => {
    expect(welfareAccountDtoSchema.safeParse({ status: 'locked', loginFailures: 0, verified: null, lastFailure: null }).success).toBe(false);
    expect(
      welfareAccountDtoSchema.safeParse({
        status: 'none',
        loginFailures: 0,
        verified: null,
        lastFailure: { reason: 'WHO_KNOWS', message: 'x', at: AT },
      }).success,
    ).toBe(false);
  });

  it('never lets a password field through on the account', () => {
    const leaked = { status: 'verified', loginFailures: 0, verified: { cardLoginIdMasked: 'de****', cardSuffix: '3456', cardNumberMasked: '1234-****-****-3456', verifiedAt: AT, cardPassword: 'secret' }, lastFailure: null };

    expect(JSON.stringify(welfareAccountDtoSchema.parse(leaked))).not.toContain('secret');
  });

  it('parses the overview', () => {
    const sample: WelfareOverviewDto = {
      accountStatus: 'verified',
      isManager: true,
      balanceReady: true,
      badges: { account: false, transactions: true, capture: false, members: true },
      captureMonth: null,
    };
    const pending: WelfareOverviewDto = {
      ...sample,
      balanceReady: false,
      badges: { account: false, transactions: false, capture: true, members: true },
      captureMonth: '2026-11',
    };
    const { balanceReady: _dropped, ...legacy } = sample;

    expect(welfareOverviewDtoSchema.parse(sample)).toEqual(sample);
    expect(welfareOverviewDtoSchema.parse(pending)).toEqual(pending);
    expect(welfareOverviewDtoSchema.safeParse(legacy).success).toBe(false);
    expect(welfareOverviewDtoSchema.safeParse({ ...sample, badges: { account: false } }).success).toBe(false);
  });

  it('parses transactions, with and without new items and a collection time', () => {
    const full: WelfareTransactionsDto = {
      from: '2026-12-01',
      to: '2026-12-09',
      newItems: [TX],
      items: [TX, { ...TX, id: 'b', category: '식비' }],
      total: 17000,
      collectedAt: AT,
    };
    const empty: WelfareTransactionsDto = { from: '2026-12-01', to: '2026-12-09', newItems: [], items: [], total: 0, collectedAt: null };

    expect(welfareTransactionsDtoSchema.parse(full)).toEqual(full);
    expect(welfareTransactionsDtoSchema.parse(empty)).toEqual(empty);
    expect(welfareTransactionsDtoSchema.safeParse({ ...full, items: [{ ...TX, amount: '8500' }] }).success).toBe(false);
  });

  it('parses the summary', () => {
    const sample: WelfareSummaryDto = {
      month: '2026-12',
      from: '2026-12-01',
      to: '2026-12-31',
      prevBalance: 12000,
      monthlyCredit: 300000,
      availableAmount: 312000,
      usedAmount: 88500,
      usedPercent: 28,
      remainingAmount: 223500,
      daysLeft: 23,
      dailyBudget: 9717,
    };

    expect(welfareSummaryDtoSchema.parse(sample)).toEqual(sample);
  });

  it('parses a summary that is overspent (negative remaining amount)', () => {
    const overspent = welfareSummaryDtoSchema.safeParse({
      month: '2026-12',
      from: '2026-12-01',
      to: '2026-12-31',
      prevBalance: 0,
      monthlyCredit: 300000,
      availableAmount: 300000,
      usedAmount: 310000,
      usedPercent: 103,
      remainingAmount: -10000,
      daysLeft: 1,
      dailyBudget: -10000,
    });

    expect(overspent.success).toBe(true);
  });

  it('parses the calendar', () => {
    const sample: WelfareCalendarDto = {
      month: '2026-12',
      total: 8500,
      days: [{ date: '2026-12-08', total: 8500, items: [TX] }],
      hasPrev: true,
      hasNext: false,
    };

    expect(welfareCalendarDtoSchema.parse(sample)).toEqual(sample);
    expect(welfareCalendarDtoSchema.parse({ ...sample, days: [] }).days).toEqual([]);
  });

  it('parses a month capture: missing, unsigned, signed and deemed', () => {
    const state = { createdAt: AT, signedAt: null, signDeadline: AT };
    const asked = { collection: { ...COLLECTION, signStatus: 'pending' as const, askedAgain: true }, managerNickname: '바기' };
    const notAsked = { collection: null, managerNickname: '바기' };
    const missing: WelfareCaptureDto = { ...notAsked, month: '2026-12', capture: null, hasPrev: true, hasNext: false };
    const unsigned: WelfareCaptureDto = { ...asked, month: '2026-11', capture: { ...state, status: 'unsigned' }, hasPrev: true, hasNext: true };
    const signed: WelfareCaptureDto = { ...asked, month: '2026-11', capture: { ...state, signedAt: AT, status: 'signed' }, hasPrev: true, hasNext: true };
    const deemed: WelfareCaptureDto = { ...notAsked, month: '2026-11', capture: { ...state, status: 'deemed' }, hasPrev: true, hasNext: true };

    for (const sample of [missing, unsigned, signed, deemed]) {
      expect(welfareCaptureDtoSchema.parse(sample)).toEqual(sample);
    }
  });

  it('refuses a capture without a known status or a sign deadline', () => {
    const capture = { createdAt: AT, signedAt: null, status: 'unsigned', signDeadline: AT };
    const sample = { month: '2026-11', capture, collection: null, managerNickname: '바기', hasPrev: true, hasNext: true };
    expect(welfareCaptureDtoSchema.safeParse(sample).success).toBe(true);
    const { signDeadline: _deadline, ...withoutDeadline } = capture;

    expect(welfareCaptureDtoSchema.safeParse({ ...sample, capture: { ...capture, status: 'late' } }).success).toBe(false);
    expect(welfareCaptureDtoSchema.safeParse({ ...sample, capture: withoutDeadline }).success).toBe(false);
  });

  it('parses a capture image and refuses anything that is not plain base64 png data', () => {
    const sample: WelfareCaptureImageDto = { month: '2026-11', mime: 'image/png', base64: 'iVBORw0KGgo=', width: 1920, height: 5400, signedAt: null, status: 'unsigned', signDeadline: AT, strokes: null };
    const signed = { ...sample, status: 'signed', signedAt: AT, strokes: [[{ x: 0.1, y: 0.9 }]] };

    expect(welfareCaptureImageDtoSchema.parse(sample)).toEqual(sample);
    expect(welfareCaptureImageDtoSchema.parse(signed)).toEqual(signed);
    expect(welfareCaptureImageDtoSchema.safeParse({ ...signed, strokes: [[{ x: 1.2, y: 0 }]] }).success).toBe(false);
    expect(welfareCaptureImageDtoSchema.safeParse({ ...sample, mime: 'image/svg+xml' }).success).toBe(false);
    expect(welfareCaptureImageDtoSchema.safeParse({ ...sample, base64: 'x" onerror="alert(1)' }).success).toBe(false);
    expect(welfareCaptureImageDtoSchema.safeParse({ ...sample, width: 0 }).success).toBe(false);
    expect(welfareCaptureImageDtoSchema.parse({ ...sample, status: 'deemed' }).status).toBe('deemed');
    expect(welfareCaptureImageDtoSchema.safeParse({ ...sample, status: 'late' }).success).toBe(false);
  });

  it('parses a capture the manager looks at, and one that is not there', () => {
    const member = { userId: 'u1', nickname: '디키', name: null, character: CHARACTER, status: 'signed', signedAt: AT, left: false };
    const capture = { mime: 'image/png', base64: 'aGVsbG8=', width: 100, height: 50, strokes: [[{ x: 0.1, y: 0.9 }]] };
    const sample = { collection: COLLECTION, member, capture };

    expect(welfareCollectionMemberDtoSchema.parse(sample)).toEqual(sample);
    expect(welfareCollectionMemberDtoSchema.parse({ ...sample, capture: null }).capture).toBeNull();
    expect(welfareCollectionMemberDtoSchema.safeParse({ ...sample, capture: { ...capture, base64: 'x" onerror="alert(1)' } }).success).toBe(false);
  });

  it('parses the alarms', () => {
    const sample: WelfareAlarmsDto = { briefing: false, newItems: true, capture: false };

    expect(welfareAlarmsDtoSchema.parse(sample)).toEqual(sample);
    expect(welfareAlarmsDtoSchema.safeParse({ briefing: 'on', newItems: true, capture: false }).success).toBe(false);
  });

  it('parses admin members: verified with and without a previous balance, and unverified', () => {
    const sample: WelfareAdminMembersDto = {
      members: [
        { userId: 'u1', nickname: '디키', slackId: 'U012AB3CD', character: CHARACTER, verified: true, verifiedAt: AT, prevBalance: 0 },
        { userId: 'u2', nickname: '모모', slackId: 'U0AAAAAA1', character: CHARACTER, verified: true, verifiedAt: AT, prevBalance: null },
        { userId: 'u4', nickname: '초과', slackId: 'U0CCCCCC3', character: CHARACTER, verified: true, verifiedAt: AT, prevBalance: -12300 },
        { userId: 'u3', nickname: '나나', slackId: 'U0BBBBBB2', character: CHARACTER, verified: false, verifiedAt: null, prevBalance: null },
      ],
    };

    expect(welfareAdminMembersDtoSchema.parse(sample)).toEqual(sample);
  });

  it('parses the team credit', () => {
    const sample: WelfareCreditDto = { monthlyCredit: 300000 };

    expect(welfareCreditDtoSchema.parse(sample)).toEqual(sample);
  });

  it('requires the login failure count on the account and rejects the removed WORKER_UNAVAILABLE reason', () => {
    expect(welfareAccountDtoSchema.safeParse({ status: 'none', verified: null, lastFailure: null }).success).toBe(false);
    expect(
      welfareAccountDtoSchema.safeParse({
        status: 'none',
        loginFailures: 0,
        verified: null,
        lastFailure: { reason: 'WORKER_UNAVAILABLE', message: 'x', at: AT },
      }).success,
    ).toBe(false);
    expect(
      welfareAccountDtoSchema.safeParse({
        status: 'none',
        loginFailures: 0,
        verified: null,
        lastFailure: { reason: 'BROWSER_NOT_FOUND', message: 'x', at: AT },
      }).success,
    ).toBe(true);
  });

  it('accepts an account verified before the full card number was collected, and never an unmasked number', () => {
    const account = (cardNumberMasked: unknown) => ({
      status: 'verified',
      loginFailures: 0,
      verified: { cardLoginIdMasked: 'de****', cardSuffix: '3456', cardNumberMasked, verifiedAt: AT },
      lastFailure: null,
    });

    expect(welfareAccountDtoSchema.safeParse(account(null)).success).toBe(true);
    expect(welfareAccountDtoSchema.safeParse(account('1234-****-****-3456')).success).toBe(true);
    expect(welfareAccountDtoSchema.safeParse(account('1234-5678-9012-3456')).success).toBe(false);
    expect(welfareAccountDtoSchema.safeParse(account('1234567890123456')).success).toBe(false);
    expect(welfareAccountDtoSchema.safeParse(account(undefined)).success).toBe(false);
  });

  it('parses the collect plan, blocked or not', () => {
    const plan: WelfareCollectPlanDto = {
      blocked: false,
      today: '2026-12-09',
      collectMonths: ['2026-12'],
      backfillMonths: ['2026-11'],
      captureMonths: ['2026-11'],
      knownApprovalNos: { '2026-12': ['11112222', '33334444'] },
    };
    const blocked: WelfareCollectPlanDto = { blocked: true, today: '2026-12-09', collectMonths: [], backfillMonths: [], captureMonths: [], knownApprovalNos: {} };

    expect(welfareCollectPlanDtoSchema.parse(plan)).toEqual(plan);
    expect(welfareCollectPlanDtoSchema.parse(blocked)).toEqual(blocked);
  });

  it('rejects a collect plan whose months or today are not in the agreed format', () => {
    const plan = { blocked: false, today: '2026-12-09', collectMonths: ['2026-12'], captureMonths: [], knownApprovalNos: {} };

    expect(welfareCollectPlanDtoSchema.safeParse({ ...plan, collectMonths: ['2026-13'] }).success).toBe(false);
    expect(welfareCollectPlanDtoSchema.safeParse({ ...plan, backfillMonths: ['2026-13'] }).success).toBe(false);
    // 예전 서버의 계획에는 옛 달이 없다.
    expect(welfareCollectPlanDtoSchema.parse(plan).backfillMonths).toEqual([]);
    expect(welfareCollectPlanDtoSchema.safeParse({ ...plan, captureMonths: ['../etc'] }).success).toBe(false);
    expect(welfareCollectPlanDtoSchema.safeParse({ ...plan, today: 'today' }).success).toBe(false);
    expect(welfareCollectPlanDtoSchema.safeParse({ ...plan, knownApprovalNos: { '2026-12': [1] } }).success).toBe(false);
  });

  it('parses the collect upload result', () => {
    const sample: WelfareCollectResultDto = { newCount: 2, deferred: false };

    expect(welfareCollectResultDtoSchema.parse(sample)).toEqual(sample);
    expect(welfareCollectResultDtoSchema.safeParse({ newCount: -1, deferred: false }).success).toBe(false);
  });

  it('parses the collect status of the team', () => {
    const sample: WelfareCollectStatusDto = {
      captureMonth: '2026-11',
      collection: COLLECTION,
      checkedAt: AT,
      members: [
        { userId: 'u1', nickname: '디키', character: CHARACTER, accountStatus: 'verified', lastCollectedAt: AT, lastError: null, lastMonthCapture: 'signed', signStatus: 'signed' },
        { userId: 'u2', nickname: '모모', character: CHARACTER, accountStatus: 'blocked', lastCollectedAt: null, lastError: { reason: 'LOGIN_FAILED', at: AT }, lastMonthCapture: 'none', signStatus: 'pending' },
        { userId: 'u3', nickname: '나나', character: CHARACTER, accountStatus: 'none', lastCollectedAt: null, lastError: null, lastMonthCapture: 'unsigned', signStatus: null },
      ],
    };

    expect(welfareCollectStatusDtoSchema.parse(sample)).toEqual(sample);
  });

  it('rejects a collect status with a verifying member or an unknown capture state', () => {
    const member = { userId: 'u1', nickname: '디키', character: CHARACTER, accountStatus: 'verified', lastCollectedAt: null, lastError: null, lastMonthCapture: 'none', signStatus: null };
    const status = (patch: object) => ({ captureMonth: '2026-11', collection: null, checkedAt: AT, members: [{ ...member, ...patch }] });

    expect(welfareCollectStatusDtoSchema.safeParse(status({ accountStatus: 'verifying' })).success).toBe(false);
    expect(welfareCollectStatusDtoSchema.safeParse(status({ lastMonthCapture: 'maybe' })).success).toBe(false);
    expect(welfareCollectStatusDtoSchema.safeParse(status({ lastMonthCapture: 'deemed' })).success).toBe(true);
    expect(welfareCollectStatusDtoSchema.safeParse(status({ lastError: { reason: 'NOPE', at: AT } })).success).toBe(false);
  });

  it('parses the 슬랙 bot setting in both modes', () => {
    const fallback: WelfareSlackDto = { mode: 'default', custom: null };
    const custom: WelfareSlackDto = {
      mode: 'custom',
      custom: { botName: '복후비봇', workspace: '디자인팀', tokenMasked: 'xoxb-****-9f3a', verifiedAt: AT, lastError: null },
    };
    const broken: WelfareSlackDto = {
      mode: 'custom',
      custom: { botName: '복후비봇', workspace: '디자인팀', tokenMasked: 'xoxb-****-9f3a', verifiedAt: AT, lastError: 'token_revoked' },
    };

    for (const sample of [fallback, custom, broken]) {
      expect(welfareSlackDtoSchema.parse(sample)).toEqual(sample);
    }
    expect(welfareSlackDtoSchema.safeParse({ mode: 'webhook', custom: null }).success).toBe(false);
  });

  it('never lets a raw bot token through on the 슬랙 setting', () => {
    const leaked = {
      mode: 'custom',
      custom: { botName: 'b', workspace: 'w', tokenMasked: 'xoxb-****-9f3a', verifiedAt: AT, lastError: null, botToken: 'xoxb-raw-secret' },
    };

    expect(JSON.stringify(welfareSlackDtoSchema.parse(leaked))).not.toContain('xoxb-raw-secret');
  });

  it('parses the ledger status and refuses unknown capture states', () => {
    const sample: WelfareLedgerStatusDto = {
      month: '2026-11',
      ready: false,
      collection: COLLECTION,
      activeMonth: '2026-10',
      missingDeadline: AT,
      members: [
        { userId: 'u1', nickname: '디키', name: '김디키', character: CHARACTER, capture: 'signed', hasCapture: true, signStatus: 'signed', signedAt: AT, askedAgain: false, accountStatus: 'verified', lastCollectedAt: AT, blocking: false, signDeadline: AT },
        { userId: 'u2', nickname: '모모', name: null, character: CHARACTER, capture: 'deemed', hasCapture: true, signStatus: null, signedAt: null, askedAgain: false, accountStatus: 'verified', lastCollectedAt: AT, blocking: false, signDeadline: AT },
        { userId: 'u3', nickname: '나나', name: null, character: CHARACTER, capture: 'unsigned', hasCapture: true, signStatus: 'pending', signedAt: null, askedAgain: false, accountStatus: 'verified', lastCollectedAt: AT, blocking: true, signDeadline: AT },
        { userId: 'u4', nickname: '루루', name: null, character: CHARACTER, capture: 'none', hasCapture: false, signStatus: 'pending', signedAt: null, askedAgain: false, accountStatus: 'blocked', lastCollectedAt: null, blocking: true, signDeadline: null },
      ],
      excludedNicknames: ['홍길동'],
    };
    const [first] = sample.members;

    expect(welfareLedgerStatusDtoSchema.parse(sample)).toEqual(sample);
    expect(welfareLedgerStatusDtoSchema.parse({ ...sample, ready: true, collection: null, members: [] }).members).toEqual([]);
    expect(welfareLedgerStatusDtoSchema.safeParse({ ...sample, collection: undefined }).success).toBe(false);
    expect(welfareLedgerStatusDtoSchema.safeParse({ ...sample, month: '2026-13' }).success).toBe(false);
    expect(welfareLedgerStatusDtoSchema.safeParse({ ...sample, members: [{ ...first, capture: 'late' }] }).success).toBe(false);
    expect(welfareLedgerStatusDtoSchema.safeParse({ ...sample, members: [{ ...first, blocking: 'yes' }] }).success).toBe(false);
  });

  it('parses the ledger file', () => {
    const sample: WelfareLedgerDto = {
      fileName: '2026_12_디자인팀_복리후생비.xlsx',
      base64: 'UEsDBBQ=',
      includedCount: 3,
      excludedNicknames: ['홍길동', '김철수'],
    };
    const everyone: WelfareLedgerDto = { ...sample, excludedNicknames: [] };
    const { includedCount: _count, ...withoutCount } = sample;

    expect(welfareLedgerDtoSchema.parse(sample)).toEqual(sample);
    expect(welfareLedgerDtoSchema.parse(everyone)).toEqual(everyone);
    expect(welfareLedgerDtoSchema.safeParse({ ...sample, base64: 'not base64!' }).success).toBe(false);
    expect(welfareLedgerDtoSchema.safeParse(withoutCount).success).toBe(false);
    expect(welfareLedgerDtoSchema.safeParse({ ...sample, includedCount: -1 }).success).toBe(false);
  });
});

describe('team and user schemas with the welfare and asset manager flags', () => {
  const member = { id: 'u1', nickname: '디키', name: '홍길동', slackId: 'U012AB3CD', role: 'admin', welfareManager: true, assetManager: false, parkingManager: false, weeklyReportManager: false, character: CHARACTER, joinedAt: AT };

  it('requires welfareManager on team members', () => {
    const team = { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', members: [member], joinRequests: [] };
    const { welfareManager: _dropped, ...legacy } = member;

    expect(teamDtoSchema.parse(team)).toEqual(team);
    expect(teamDtoSchema.safeParse({ ...team, members: [legacy] }).success).toBe(false);
  });

  it('requires assetManager on team members', () => {
    const team = { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', members: [{ ...member, assetManager: true, parkingManager: false, weeklyReportManager: false }], joinRequests: [] };
    const { assetManager: _dropped, ...legacy } = member;

    expect(teamDtoSchema.parse(team)).toEqual(team);
    expect(teamDtoSchema.safeParse({ ...team, members: [legacy] }).success).toBe(false);
  });

  it('requires welfareManager and assetManager on my team', () => {
    const user = {
      id: 'u1',
      loginId: 'deekee',
      nickname: '디키',
      name: '홍길동',
      slackId: 'U012AB3CD',
      character: CHARACTER,
      team: { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', role: 'member', welfareManager: true, assetManager: true, parkingManager: false, weeklyReportManager: false },
      pendingJoin: null,
      operator: false,
    };

    expect(userDtoSchema.parse(user)).toEqual(user);
    expect(userDtoSchema.safeParse({ ...user, team: { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', role: 'member' } }).success).toBe(false);
    // 복후비 관리자 값만 있고 자산 관리자 값이 없는 옛 응답도 받지 않는다.
    expect(userDtoSchema.safeParse({ ...user, team: { id: 't1', department: '보안연구소', name: '디자인팀', code: 'ABC234', role: 'member', welfareManager: true } }).success).toBe(false);
  });
});
