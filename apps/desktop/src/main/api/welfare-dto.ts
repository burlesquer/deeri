import {
  characterSchema,
  welfareAlarmsSchema,
  type WelfareAccountDto,
  type WelfareAdminMembersDto,
  type WelfareAlarmsDto,
  type WelfareCalendarDto,
  type WelfareCollectionMemberDto,
  type WelfareCollectPlanDto,
  type WelfareCollectResultDto,
  type WelfareCollectStatusDto,
  type WelfareCaptureDto,
  type WelfareCaptureImageDto,
  type WelfareCreditDto,
  type WelfareLedgerDto,
  type WelfareLedgerStatusDto,
  type WelfareOverviewDto,
  type WelfareSlackDto,
  type WelfareSummaryDto,
  type WelfareTransactionDto,
  type WelfareTransactionsDto,
} from '@deeri/shared';
import { z } from 'zod';
import { collectionDtoSchema, collectionMemberDtoSchema, collectionSignStatusSchema } from './collection-dto';

/** 복리후생비 응답 검증용 스키마. 모양은 @deeri/shared welfare.ts의 DTO 인터페이스와 같아야 한다. */
const accountStatusSchema = z.enum(['none', 'verifying', 'verified', 'blocked']);
const failureReasonSchema = z.enum(['LOGIN_FAILED', 'CARD_NOT_FOUND', 'SITE_ERROR', 'BROWSER_NOT_FOUND']);
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const amount = z.number().int();
const count = z.number().int().nonnegative();

export const welfareAccountDtoSchema: z.ZodType<WelfareAccountDto> = z.object({
  status: accountStatusSchema,
  loginFailures: count,
  verified: z
    .object({
      cardLoginIdMasked: z.string(),
      cardSuffix: z.string(),
      // 가린 번호만 온다. 숫자가 8자리 넘게 보이면(전체 번호가 샜다면) 받지 않는다.
      cardNumberMasked: z
        .string()
        .regex(/^\d{4}-\*{4}-\*{4}-\d{4}$/)
        .nullable(),
      verifiedAt: z.string(),
    })
    .nullable(),
  lastFailure: z
    .object({
      reason: failureReasonSchema,
      message: z.string(),
      at: z.string(),
    })
    .nullable(),
});

export const welfareOverviewDtoSchema: z.ZodType<WelfareOverviewDto> = z.object({
  accountStatus: accountStatusSchema,
  isManager: z.boolean(),
  balanceReady: z.boolean(),
  badges: z.object({
    account: z.boolean(),
    transactions: z.boolean(),
    capture: z.boolean(),
    members: z.boolean(),
  }),
  captureMonth: monthSchema.nullable(),
});

const transactionDtoSchema: z.ZodType<WelfareTransactionDto> = z.object({
  id: z.string(),
  date: z.string(),
  merchant: z.string(),
  amount,
  category: z.string().nullable(),
});

export const welfareTransactionsDtoSchema: z.ZodType<WelfareTransactionsDto> = z.object({
  from: z.string(),
  to: z.string(),
  newItems: z.array(transactionDtoSchema),
  items: z.array(transactionDtoSchema),
  total: amount,
  collectedAt: z.string().nullable(),
});

export const welfareSummaryDtoSchema: z.ZodType<WelfareSummaryDto> = z.object({
  month: z.string(),
  from: z.string(),
  to: z.string(),
  prevBalance: amount,
  monthlyCredit: amount,
  availableAmount: amount,
  usedAmount: amount,
  usedPercent: z.number(),
  remainingAmount: amount,
  daysLeft: count,
  dailyBudget: amount,
});

export const welfareCalendarDtoSchema: z.ZodType<WelfareCalendarDto> = z.object({
  month: z.string(),
  total: amount,
  days: z.array(z.object({ date: z.string(), total: amount, items: z.array(transactionDtoSchema) })),
  hasPrev: z.boolean(),
  hasNext: z.boolean(),
});

/** 캡처의 서명 상태: 서명 전(기한 안) / 서명함 / 자동 서명(서명하지 않은 채 기한이 지났다) */
const captureStatusSchema = z.enum(['unsigned', 'signed', 'deemed']);
const memberCaptureSchema = z.enum(['none', 'unsigned', 'signed', 'deemed']);

export const welfareCaptureDtoSchema: z.ZodType<WelfareCaptureDto> = z.object({
  month: z.string(),
  capture: z
    .object({
      createdAt: z.string(),
      signedAt: z.string().nullable(),
      status: captureStatusSchema,
      signDeadline: z.string(),
    })
    .nullable(),
  collection: collectionDtoSchema.extend({ signStatus: collectionSignStatusSchema, askedAgain: z.boolean() }).nullable(),
  managerNickname: z.string(),
  hasPrev: z.boolean(),
  hasNext: z.boolean(),
});

/** 획은 그리기 전에 좌표가 0~1 안인지 확인한다. */
const ratio = z.number().min(0).max(1);

const captureImageShape = {
  mime: z.literal('image/png'),
  // data: URL에 그대로 들어가므로 base64 글자만 받는다.
  base64: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  strokes: z.array(z.array(z.object({ x: ratio, y: ratio }))).nullable(),
};

export const welfareCaptureImageDtoSchema: z.ZodType<WelfareCaptureImageDto> = z.object({
  month: z.string(),
  ...captureImageShape,
  signedAt: z.string().nullable(),
  status: captureStatusSchema,
  signDeadline: z.string(),
});

export const welfareCollectionMemberDtoSchema: z.ZodType<WelfareCollectionMemberDto> = z.object({
  collection: collectionDtoSchema,
  member: collectionMemberDtoSchema,
  capture: z.object(captureImageShape).nullable(),
});

export const welfareAlarmsDtoSchema: z.ZodType<WelfareAlarmsDto> = welfareAlarmsSchema;

export const welfareAdminMembersDtoSchema: z.ZodType<WelfareAdminMembersDto> = z.object({
  members: z.array(
    z.object({
      userId: z.string(),
      nickname: z.string(),
      slackId: z.string(),
      character: characterSchema,
      verified: z.boolean(),
      verifiedAt: z.string().nullable(),
      prevBalance: amount.nullable(),
    }),
  ),
});

export const welfareCreditDtoSchema: z.ZodType<WelfareCreditDto> = z.object({ monthlyCredit: amount });

/** 서버가 정해 주는 "이 PC가 지금 할 일". 달 형식이 아니면 받지 않는다(그대로 우리카드 조회에 쓰인다). */
export const welfareCollectPlanDtoSchema: z.ZodType<WelfareCollectPlanDto, z.ZodTypeDef, unknown> = z.object({
  blocked: z.boolean(),
  today: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
  collectMonths: z.array(monthSchema),
  // 예전 서버는 보내지 않는다.
  backfillMonths: z.array(monthSchema).default([]),
  captureMonths: z.array(monthSchema),
  knownApprovalNos: z.record(z.array(z.string())),
});

export const welfareCollectResultDtoSchema: z.ZodType<WelfareCollectResultDto> = z.object({
  newCount: count,
  deferred: z.boolean(),
});

export const welfareCollectStatusDtoSchema: z.ZodType<WelfareCollectStatusDto> = z.object({
  captureMonth: monthSchema,
  collection: collectionDtoSchema.nullable(),
  members: z.array(
    z.object({
      userId: z.string(),
      nickname: z.string(),
      character: characterSchema,
      accountStatus: z.enum(['none', 'verified', 'blocked']),
      lastCollectedAt: z.string().nullable(),
      lastError: z.object({ reason: failureReasonSchema, at: z.string() }).nullable(),
      lastMonthCapture: memberCaptureSchema,
      signStatus: collectionSignStatusSchema.nullable(),
    }),
  ),
  checkedAt: z.string(),
});

/** 팀의 슬랙 봇 설정. 토큰 원문은 오지 않는다(가린 값만). */
export const welfareSlackDtoSchema: z.ZodType<WelfareSlackDto> = z.object({
  mode: z.enum(['default', 'custom']),
  custom: z
    .object({
      botName: z.string(),
      workspace: z.string(),
      tokenMasked: z.string(),
      verifiedAt: z.string(),
      lastError: z.string().nullable(),
    })
    .nullable(),
});

export const welfareLedgerDtoSchema: z.ZodType<WelfareLedgerDto> = z.object({
  fileName: z.string(),
  base64: z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/),
  includedCount: z.number().int().nonnegative(),
  excludedNicknames: z.array(z.string()),
});

/** 그 달의 취합과, 장부에 들어갈 사람들의 서명·캡처 상태 */
export const welfareLedgerStatusDtoSchema: z.ZodType<WelfareLedgerStatusDto> = z.object({
  month: monthSchema,
  ready: z.boolean(),
  collection: collectionDtoSchema.nullable(),
  activeMonth: monthSchema.nullable(),
  missingDeadline: z.string(),
  members: z.array(
    z.object({
      userId: z.string(),
      nickname: z.string(),
      name: z.string().nullable(),
      character: characterSchema,
      capture: memberCaptureSchema,
      hasCapture: z.boolean(),
      signStatus: collectionSignStatusSchema.nullable(),
      signedAt: z.string().nullable(),
      askedAgain: z.boolean(),
      accountStatus: z.enum(['none', 'verified', 'blocked']),
      lastCollectedAt: z.string().nullable(),
      blocking: z.boolean(),
      signDeadline: z.string().nullable(),
    }),
  ),
  excludedNicknames: z.array(z.string()),
});
