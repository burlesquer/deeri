import { z } from 'zod';
import type { Character } from './character.js';
import { collectionRequestSchema, type CollectionDto, type CollectionMemberDto, type CollectionSignStatus } from './collection.js';
import { collectedItemSchema } from './welfare-collector.js';

/**
 * 복리후생비(복후비): 팀 단위 기능. 팀에 속한 사람만 쓸 수 있고,
 * 우리카드 계정 인증(계정 메뉴)을 마치기 전에는 계정 조회/인증과 overview 말고는 모두 WELFARE_NOT_VERIFIED.
 * 인증을 마쳤어도, 복후비 관리자가 그 사람의 전월 잔액을 기입하기 전에는 사용내역(결제내역/요약/캘린더/캡처)과
 * 알림을 쓸 수 없다(WELFARE_BALANCE_PENDING). 복후비 관리자 자신도 같다(자기 잔액을 직접 기입하면 된다).
 * 관리자 메뉴(/welfare/admin/*)는 이 잠금과 무관하다(다운로드 포함).
 * 장부 엑셀에는 그 달의 가장 최근 취합에서 서명했거나 자동 서명된 팀원만 찍힌다. 요청하지 않은 사람(캡처가 없는 사람 포함)은 줄 자체가 없다.
 *
 * 수집은 서버가 하지 않는다. Deeri를 설치한 각자의 PC가 본인 우리카드 계정으로 수집해서 결과만 올린다
 * (welfare-collector.ts). 우리카드 아이디/비밀번호는 서버로 오지 않고, 서버는 프로세스 하나로 모든 팀을 팀별로 관리한다.
 * PC가 켜져 있고 앱이 떠 있을 때만 수집되며, 켜지면 그동안 밀린 수집과 캡처를 따라잡는다.
 *
 * 로그인 실패(LOGIN_FAILED)가 연속 3번 쌓이면 계정이 잠긴다(status 'blocked'): 계정 메뉴에 알림(!)이 뜨고,
 * 재인증에 성공할 때까지 자동 수집이 멈추며 계정 말고는 모두 WELFARE_REVERIFY_REQUIRED.
 *
 * 서명은 취합(collection.ts, 범위는 달)마다 받는다: 복후비 관리자가 끝난 달의 취합을 요청하면, 장부에 들어가고
 * 캡처가 있는 사람 가운데 고른 사람이 기한까지 서명한다. 캡처 그림은 그대로 두고 획만 따로 남긴다.
 * 서명한 캡처는 복후비 관리자도 본다. 서명하지 않은 캡처는 본인만 본다.
 * 0.1.21까지는 서명을 그림에 그려 넣었다. 그 캡처는 원본이 없으므로, 새로 요청하면 PC가 우리카드에서
 * 원본을 다시 받아 바꾸고(captureMonths), 그때까지는 캡처가 없는 것으로 친다.
 *
 * 날짜는 모두 한국 시간(KST) 기준 문자열: 날짜 'YYYY-MM-DD', 달 'YYYY-MM'.
 * 조회할 수 있는 범위는 작년 1월 1일 ~ 오늘. 그보다 오래된 자료는 서버가 폐기한다.
 */

export const WELFARE_LIMITS = {
  /** 팀 크레딧(한 사람이 한 달에 받는 금액) 기본값 */
  defaultMonthlyCredit: 300_000,
  amountMax: 100_000_000,
  cardLoginIdMax: 40,
  cardPasswordMax: 64,
  cardSuffixLength: 4,
  slackBotTokenMax: 255,
  /** 서명 한 번에 받을 수 있는 획 수 / 획 하나의 점 수 */
  signatureStrokesMax: 200,
  signaturePointsMax: 2_000,
  /** 연속 로그인 실패가 이만큼 쌓이면 재인증할 때까지 잠긴다 */
  loginFailuresBeforeBlock: 3,
  /** 한 번에 올릴 수 있는 한 달 내역 건수 */
  uploadItemsMax: 3_000,
  /** 캡처 PNG: base64 길이 / 가로 / 세로 / 전체 픽셀 수 한도 */
  captureBase64Max: 16_000_000,
  captureWidthMax: 4_000,
  captureHeightMax: 40_000,
  capturePixelsMax: 60_000_000,
} as const;

export const welfareDateSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, '날짜 형식이 아닙니다.');
export const welfareMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, '달 형식이 아닙니다.');

const amountSchema = z
  .number({ message: '금액을 숫자로 입력해 주세요.' })
  .int('금액은 원 단위 정수여야 합니다.')
  .min(0, '금액은 0원 이상이어야 합니다.')
  .max(WELFARE_LIMITS.amountMax, '금액이 너무 큽니다.');

/**
 * 전월 잔액은 음수일 수 있다: 지난달에 사용가능금액보다 더 썼으면 그만큼이 이번 달로 넘어온다.
 * 한도는 양쪽이 같다(-amountMax ~ amountMax).
 */
const signedAmountSchema = z
  .number({ message: '금액을 숫자로 입력해 주세요.' })
  .int('금액은 원 단위 정수여야 합니다.')
  .min(-WELFARE_LIMITS.amountMax, '금액이 너무 작습니다.')
  .max(WELFARE_LIMITS.amountMax, '금액이 너무 큽니다.');

// ---------- 요청 ----------

/** 카드번호 자릿수. 우리카드 법인카드는 16자리다. */
export const WELFARE_CARD_NUMBER_LENGTH = 16;

/** 카드번호 전체. 화면에서는 '-'나 공백을 섞어 넣어도 되고, 숫자 16자리로 정리된다. */
export const cardNumberSchema = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\d{16}$/, '카드번호 16자리를 숫자로 입력해 주세요.'));

/** 로그인 뒤 카드를 고를 때 쓰는 끝 4자리 */
export function cardSuffixOf(cardNumber: string): string {
  return cardNumber.slice(-WELFARE_LIMITS.cardSuffixLength);
}

/** 장부에 찍는 모양: 1234-5678-9012-3456 */
export function formatCardNumber(cardNumber: string): string {
  return cardNumber.replace(/(\d{4})(?=\d)/g, '$1-');
}

/** 화면에 보여 주는 모양: 1234-****-****-3456 */
export function maskCardNumber(cardNumber: string): string {
  return `${cardNumber.slice(0, 4)}-****-****-${cardSuffixOf(cardNumber)}`;
}

/**
 * 우리카드 인증(최초/재인증) 입력. 화면 -> 데스크톱 메인 프로세스까지만 가고 서버로는 가지 않는다.
 * 카드번호는 전체를 받지만, 그 PC에서 실제로 로그인한 뒤 카드를 고를 때는 끝 4자리만 쓴다.
 * 로그인하고 그 카드의 이용내역까지 조회되어야 인증된다. 전체 번호는 장부(엑셀)에 찍으려고 서버에 암호화해 둔다.
 */
export const welfareVerifySchema = z.object({
  cardLoginId: z.string().trim().min(1, '우리카드 아이디를 입력해 주세요.').max(WELFARE_LIMITS.cardLoginIdMax),
  cardPassword: z.string().min(1, '우리카드 비밀번호를 입력해 주세요.').max(WELFARE_LIMITS.cardPasswordMax),
  cardNumber: cardNumberSchema,
});
export type WelfareVerifyRequest = z.infer<typeof welfareVerifySchema>;

/** PC가 인증에 성공했다고 서버에 알린다. 아이디는 앞 2글자만 남기고 가린 값만, 카드번호는 전체(숫자 16자리)를 보낸다. */
export const welfareVerifiedReportSchema = z.object({
  cardLoginIdMasked: z.string().regex(/^.{1,2}\*{1,40}$/),
  cardNumber: z.string().regex(/^\d{16}$/),
});
export type WelfareVerifiedReport = z.infer<typeof welfareVerifiedReportSchema>;

/**
 * 한 달 치 수집 결과 올리기. 그 달의 내역을 통째로 바꾼다(사라진 승인번호는 취소된 것으로 보고 지운다).
 * 내역이 있던 달에 빈 결과가 오면 사이트 오류일 수 있으므로 바로 지우지 않고, 연달아 두 번 비어야 반영한다.
 */
export const welfareCollectUploadSchema = z.object({
  month: welfareMonthSchema,
  items: z.array(collectedItemSchema).max(WELFARE_LIMITS.uploadItemsMax),
});
export type WelfareCollectUpload = z.infer<typeof welfareCollectUploadSchema>;

/** 지난달 최종 캡처 올리기. 한 번이라도 서명한 달은 덮어쓰지 않는다. */
export const welfareCaptureUploadSchema = z.object({
  month: welfareMonthSchema,
  pngBase64: z.string().min(1).max(WELFARE_LIMITS.captureBase64Max).regex(/^[A-Za-z0-9+/]+=*$/),
});
export type WelfareCaptureUpload = z.infer<typeof welfareCaptureUploadSchema>;

/** 수집 실패 알리기. LOGIN_FAILED는 서버가 연속 실패를 세고, 3번이면 계정을 잠근다. */
export const welfareCollectFailureSchema = z.object({
  reason: z.enum(['LOGIN_FAILED', 'CARD_NOT_FOUND', 'SITE_ERROR', 'BROWSER_NOT_FOUND']),
  detail: z.string().max(300).default(''),
  /** 옛 달(backfillMonths)을 채우다 실패했으면 그 달 */
  month: welfareMonthSchema.optional(),
});
export type WelfareCollectFailure = z.infer<typeof welfareCollectFailureSchema>;

/** 결제내역 기간 조회. 생략하면 이번 달 1일 ~ 오늘. 미래와 작년 1월 1일 이전은 VALIDATION. */
export const welfareTransactionsQuerySchema = z.object({
  from: welfareDateSchema.optional(),
  to: welfareDateSchema.optional(),
});
export type WelfareTransactionsQuery = z.infer<typeof welfareTransactionsQuerySchema>;

export const welfareMonthQuerySchema = z.object({ month: welfareMonthSchema });
export type WelfareMonthQuery = z.infer<typeof welfareMonthQuerySchema>;

export const welfareAlarmsSchema = z.object({
  briefing: z.boolean(),
  newItems: z.boolean(),
  capture: z.boolean(),
});
export type WelfareAlarmsDto = z.infer<typeof welfareAlarmsSchema>;

/** 서명 한 획. 점은 캡처 이미지에 대한 비율 좌표(0~1). 화면이 이미지 위에 얹어 그린다. */
const signaturePointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export const welfareSignSchema = z.object({
  strokes: z
    .array(z.array(signaturePointSchema).min(1).max(WELFARE_LIMITS.signaturePointsMax))
    .min(1, '서명을 그려 주세요.')
    .max(WELFARE_LIMITS.signatureStrokesMax),
});
export type WelfareSignRequest = z.infer<typeof welfareSignSchema>;
export type WelfareSignaturePoint = z.infer<typeof signaturePointSchema>;

/** 그 달의 취합 요청 (복후비 관리자만). 기한을 생략하면 지금부터 COLLECTION_LIMITS.defaultWindowHours */
export const welfareCollectionRequestSchema = collectionRequestSchema.extend({ month: welfareMonthSchema });
export type WelfareCollectionRequest = z.infer<typeof welfareCollectionRequestSchema>;

/** 복후비 관리자 지정 (팀 관리자만). userId는 같은 팀의 팀원(관리자 자신도 가능). */
export const welfareManagerAssignSchema = z.object({ userId: z.string().min(1) });
export type WelfareManagerAssignRequest = z.infer<typeof welfareManagerAssignSchema>;

/**
 * 팀원의 전월 잔액 기입 (복후비 관리자만, 인증된 팀원에게만). 0도 기입한 것으로 본다.
 * 지난달에 초과해서 쓴 팀원은 음수로 기입한다(예: -12300).
 */
export const welfarePrevBalanceSchema = z.object({ amount: signedAmountSchema });
export type WelfarePrevBalanceRequest = z.infer<typeof welfarePrevBalanceSchema>;

/** 팀 크레딧 일괄 설정 (복후비 관리자만). 이번 달부터 적용된다. */
export const welfareCreditSchema = z.object({ monthlyCredit: amountSchema });
export type WelfareCreditRequest = z.infer<typeof welfareCreditSchema>;

/**
 * 팀 전용 슬랙 봇 토큰 등록 (복후비 관리자만). 서버가 실제로 확인한 뒤에만 저장한다:
 * 토큰이 유효하고(auth.test), 메시지 쓰기 권한(chat:write)이 있고, 등록하는 관리자에게 시험 DM이 실제로 가야 한다.
 * 하나라도 실패하면 WELFARE_SLACK_TOKEN_INVALID 이고 기존 설정은 그대로 남는다.
 */
export const welfareSlackTokenSchema = z.object({
  botToken: z
    .string()
    .trim()
    .regex(/^xoxb-[A-Za-z0-9-]+$/, 'Slack 봇 토큰 형식이 아닙니다. (xoxb-로 시작)')
    .max(WELFARE_LIMITS.slackBotTokenMax),
});
export type WelfareSlackTokenRequest = z.infer<typeof welfareSlackTokenSchema>;

// ---------- 응답 ----------

/**
 * none: 인증한 적 없음 / verified: 인증됨 / blocked: 로그인 실패가 쌓여 재인증이 필요함.
 * verifying은 서버가 내려 주지 않는다: 인증은 PC에서 하므로 데스크톱이 진행 중일 때 덧씌우는 상태다.
 */
export type WelfareAccountStatus = 'none' | 'verifying' | 'verified' | 'blocked';

/** 인증이 실패한 이유. 화면 문구는 message로 내려간다. */
export type WelfareVerifyFailure = 'LOGIN_FAILED' | 'CARD_NOT_FOUND' | 'SITE_ERROR' | 'BROWSER_NOT_FOUND';

export interface WelfareAccountDto {
  status: WelfareAccountStatus;
  /** 연속 로그인 실패 횟수 (성공하면 0) */
  loginFailures: number;
  /** 인증된 계정(조회용). 비밀번호는 절대 내려가지 않는다. 아이디는 앞 2글자만 남기고 가린다. */
  /** cardNumberMasked: 예 '1234-****-****-3456'. 전체 번호를 받기 전에 인증한 계정은 null(재인증하면 채워진다) */
  verified: { cardLoginIdMasked: string; cardSuffix: string; cardNumberMasked: string | null; verifiedAt: string } | null;
  /** 가장 최근 인증 시도가 실패했으면 그 이유. 서버는 항상 null을 주고, 데스크톱이 이 PC에서 일어난 실패를 채운다. */
  lastFailure: { reason: WelfareVerifyFailure; message: string; at: string } | null;
}

/** 메뉴 느낌표(!) 표시와 메뉴 잠금에 쓰는 요약. 팀에 속한 사람이면 인증 전에도 받을 수 있다. */
export interface WelfareOverviewDto {
  accountStatus: WelfareAccountStatus;
  isManager: boolean;
  /** 복후비 관리자가 내 전월 잔액을 기입했는지. false면 사용내역과 알림이 잠긴다. */
  balanceReady: boolean;
  badges: {
    /** 아직 한 번도 인증하지 않았다 */
    account: boolean;
    /** 확인하지 않은 신규 결제내역이 있다 (오늘(KST) 처음 수집된 것만. 날짜가 바뀌면 꺼진다) */
    transactions: boolean;
    /** 진행 중인 취합이 내 서명을 기다린다(캡처가 아직 없어도). 서명하거나 취합이 끝나면 꺼진다 */
    capture: boolean;
    /** (복후비 관리자) 인증됐는데 전월 잔액을 기입하지 않은 팀원이 있다 */
    members: boolean;
  };
  /** 내 서명을 기다리는 달. 여러 달이면 가장 최근 달, 없으면 null */
  captureMonth: string | null;
}

export interface WelfareTransactionDto {
  /** 승인번호 + 승인일로 만든 식별자 */
  id: string;
  date: string;
  merchant: string;
  amount: number;
  category: string | null;
}

export interface WelfareTransactionsDto {
  from: string;
  to: string;
  /**
   * 아직 확인하지 않은 신규 내역(기간과 무관하게 전부). 없으면 빈 배열.
   * 처음 수집된 날(KST)이 지나면(자정) 확인하지 않았어도 신규에서 빠지고 items에만 남는다.
   */
  newItems: WelfareTransactionDto[];
  /** 기간 안의 전체 내역 (최신순) */
  items: WelfareTransactionDto[];
  total: number;
  /** 마지막으로 우리카드에서 가져온 시각 */
  collectedAt: string | null;
}

/** 이번 달 요약 (아침 브리핑과 같은 내용) */
export interface WelfareSummaryDto {
  month: string;
  from: string;
  to: string;
  prevBalance: number;
  monthlyCredit: number;
  /** 전월잔액 + 이번 달 크레딧 */
  availableAmount: number;
  usedAmount: number;
  /** 사용가능금액 대비 사용 비율(반올림한 정수 %) */
  usedPercent: number;
  remainingAmount: number;
  /** 오늘을 포함한 이번 달 남은 일수 */
  daysLeft: number;
  /** 남은잔액 / 남은 일수 (내림) */
  dailyBudget: number;
}

export interface WelfareCalendarDayDto {
  date: string;
  total: number;
  items: WelfareTransactionDto[];
}

export interface WelfareCalendarDto {
  month: string;
  total: number;
  /** 사용한 날만 들어 있다 (날짜순) */
  days: WelfareCalendarDayDto[];
  /** 이전/다음 달로 넘길 수 있는지 (작년 1월 ~ 이번 달) */
  hasPrev: boolean;
  hasNext: boolean;
}

/**
 * 캡처의 서명 상태.
 * unsigned: 진행 중인 취합이 서명을 기다린다 (서명할 수 있다)
 * signed:   그 달의 가장 최근 취합에 서명했거나, 예전 방식으로 그림에 서명했다
 * deemed:   지금은 서명할 수 없다. collection이 있으면 서명 기한이 지난 것이고, 없으면 아직 요청받지 않은 것이다
 */
export type WelfareCaptureStatus = 'unsigned' | 'signed' | 'deemed';

/** 내가 대상인 취합. signStatus가 deemed면 서명하지 않은 채 끝났다 */
export interface WelfareMyCollectionDto extends CollectionDto {
  signStatus: CollectionSignStatus;
  /** 다시 서명해 달라는 요청을 받고 아직 서명하지 않았다(pending일 때만 참) */
  askedAgain: boolean;
}

export interface WelfareCaptureDto {
  month: string;
  /** 그 달의 캡처. 아직 없으면 null. signDeadline은 취합의 기한이고, 요청받지 않았으면 createdAt이다 */
  capture: {
    createdAt: string;
    signedAt: string | null;
    status: WelfareCaptureStatus;
    signDeadline: string;
  } | null;
  /** 그 달의 가장 최근 취합. 요청 전이거나 내가 대상이 아니면 null */
  collection: WelfareMyCollectionDto | null;
  /** 복후비 관리자의 닉네임 (취합 안내에 쓴다) */
  managerNickname: string;
  hasPrev: boolean;
  hasNext: boolean;
}

export interface WelfareCaptureImageDto {
  month: string;
  mime: 'image/png';
  base64: string;
  width: number;
  height: number;
  signedAt: string | null;
  status: WelfareCaptureStatus;
  signDeadline: string;
  /** 그 달의 가장 최근 취합에 한 서명. 없거나 이미 그림에 새겨져 있으면 null */
  strokes: WelfareSignaturePoint[][] | null;
}

/** 그 취합에서 한 사람의 캡처. 자동 서명이면 strokes가 null이다. capture: 서명 전이거나 그때의 캡처가 남아 있지 않으면 null */
export interface WelfareCollectionMemberDto {
  collection: CollectionDto;
  member: CollectionMemberDto;
  capture: Pick<WelfareCaptureImageDto, 'mime' | 'base64' | 'width' | 'height' | 'strokes'> | null;
}

export interface WelfareAdminMemberDto {
  userId: string;
  nickname: string;
  slackId: string;
  character: Character;
  verified: boolean;
  verifiedAt: string | null;
  /** 복후비 관리자가 기입한 전월 잔액(초과 사용이면 음수). 아직 기입하지 않았으면 null */
  prevBalance: number | null;
}

export interface WelfareAdminMembersDto {
  members: WelfareAdminMemberDto[];
}

export interface WelfareCreditDto {
  monthlyCredit: number;
}

/** 서버가 정해 주는 "지금 이 PC가 할 일". 앱을 켰을 때와 그 뒤 1시간마다 받아서 그대로 한다. */
export interface WelfareCollectPlanDto {
  /** true면 아무것도 하지 않는다(재인증 필요) */
  blocked: boolean;
  /** 서버 기준 오늘(KST) */
  today: string;
  /**
   * 내역을 가져올 달, 할 순서대로. 달마다 따로 로그인한다.
   * backfillMonths를 모르는 예전 앱을 위해 이번 달 뒤에 옛 달이 두 개까지 붙는다. 새 앱은 그 달들을 여기서 빼고 한다.
   */
  collectMonths: string[];
  /** 아직 채우지 못한 옛 달 전부, 최근 달부터. 한 번 로그인해서 이어서 가져온다. */
  backfillMonths: string[];
  /** 캡처가 아직 없는 지난달과, 새로 서명받으려고 원본을 다시 받아야 하는 달. 매월 1일 이후 처음 켰을 때 채워진다. */
  captureMonths: string[];
  /** 달별로 이미 업종을 아는 승인번호 */
  knownApprovalNos: Record<string, string[]>;
}

export interface WelfareCollectResultDto {
  /** 이번에 새로 생긴 내역 수 */
  newCount: number;
  /** 빈 결과라서 반영을 미뤘으면 true */
  deferred: boolean;
}

/** 팀원 한 명의 수집 상태 (복후비 관리자 > 관리자 설정 > 수집 상태) */
export interface WelfareCollectStatusMemberDto {
  userId: string;
  nickname: string;
  character: Character;
  accountStatus: Exclude<WelfareAccountStatus, 'verifying'>;
  lastCollectedAt: string | null;
  /** 마지막 수집이 실패했으면 그 이유. 성공하면 null */
  lastError: { reason: WelfareVerifyFailure; at: string } | null;
  /** 지난달 캡처. none은 캡처 없음 */
  lastMonthCapture: 'none' | WelfareCaptureStatus;
  /** 지난달 취합에서의 상태. 취합이 없거나 대상이 아니면 null */
  signStatus: CollectionSignStatus | null;
}

export interface WelfareCollectStatusDto {
  /** 지난달 (lastMonthCapture가 가리키는 달) */
  captureMonth: string;
  /** 지난달의 가장 최근 취합. 요청 전이면 null */
  collection: CollectionDto | null;
  members: WelfareCollectStatusMemberDto[];
  checkedAt: string;
}

/** 기본 봇(팀 토큰이 없을 때 쓰는 서버 공용 봇)의 표시 이름 */
export const WELFARE_DEFAULT_BOT_NAME = 'TMT 봇';

/** 복후비 알림(슬랙 DM)을 어느 봇으로 보내는지. 팀별 설정 */
export interface WelfareSlackDto {
  /** default: 서버 공용 봇(TMT 봇) / custom: 팀이 등록하고 인증까지 마친 봇 */
  mode: 'default' | 'custom';
  /** 토큰 원문은 절대 내려가지 않는다. tokenMasked 예: "xoxb-****-9f3a" */
  custom: {
    botName: string;
    workspace: string;
    tokenMasked: string;
    verifiedAt: string;
    /** 등록 뒤 이 봇으로 보내다 실패한 마지막 오류(토큰 폐기 등). 없으면 null */
    lastError: string | null;
  } | null;
}

/**
 * 월별 장부 엑셀. 파일 이름은 `{연도}년_{월}월_{부서명}_{팀명}_복리후생비.xlsx`
 * (예: 2026년_1월_기술연구소_보안팀_복리후생비.xlsx). 월은 0을 채우지 않고, 부서명이 비어 있으면 그 마디는 뺀다.
 *
 * 그 달의 취합이 끝나야(모두 서명했거나 기한이 지났다) 내려받을 수 있다.
 * 취합을 요청하지 않았거나 진행 중이거나, 들어갈 사람이 한 명도 없으면 WELFARE_LEDGER_NOT_READY(409).
 */
export interface WelfareLedgerDto {
  fileName: string;
  base64: string;
  /** 장부에 찍힌 사람 수 */
  includedCount: number;
  /** 인증은 됐지만 그 달의 전월 잔액이 없어(미입력이거나 그 뒤의 달부터 입력) 장부에서 빠진 팀원의 닉네임 */
  excludedNicknames: string[];
}

/** 그 달의 취합과, 장부에 들어갈 사람들의 서명·캡처 상태 (복후비 관리자). 캡처 그림은 관리자에게 내려가지 않는다 */
export interface WelfareLedgerStatusMemberDto {
  userId: string;
  nickname: string;
  /** 이름(실명). 아직 입력하지 않았으면 null */
  name: string | null;
  character: Character;
  /** 그 달 캡처의 상태 */
  capture: 'none' | WelfareCaptureStatus;
  hasCapture: boolean;
  /** 그 달의 가장 최근 취합에서의 상태. 취합이 없거나 대상이 아니면(요청 뒤에 잔액을 기입한 사람) null */
  signStatus: CollectionSignStatus | null;
  signedAt: string | null;
  /** 다시 서명해 달라는 요청을 받고 아직 서명하지 않았다(pending일 때만 참) */
  askedAgain: boolean;
  accountStatus: Exclude<WelfareAccountStatus, 'verifying'>;
  lastCollectedAt: string | null;
  /** 진행 중인 취합이 이 사람의 서명을 기다린다 (0.1.21까지의 앱이 쓴다) */
  blocking: boolean;
  /** 캡처가 있으면 서명 기한, 없으면 null (0.1.21까지의 앱이 쓴다) */
  signDeadline: string | null;
}

export interface WelfareLedgerStatusDto {
  month: string;
  /**
   * 지금 내려받을 수 있는지: 그 달의 취합이 끝났고, 들어갈 사람이 한 명 이상이다.
   * 아직 끝나지 않은 달(이번 달)은 항상 false.
   */
  ready: boolean;
  /** 그 달의 가장 최근 취합. 요청 전이면 null */
  collection: CollectionDto | null;
  /** 진행 중인 취합의 달(이 달일 수도 있다). 없으면 null. 다른 달이 진행 중이면 새 취합을 시작할 수 없다(COLLECTION_ACTIVE) */
  activeMonth: string | null;
  /** 취합의 기한. 없으면 그 달이 끝나는 시각 (0.1.21까지의 앱이 쓴다) */
  missingDeadline: string;
  /** 장부에 들어갈 사람(인증 + 그 달의 전월 잔액 있음)만 */
  members: WelfareLedgerStatusMemberDto[];
  /** 인증은 됐지만 그 달의 전월 잔액이 없어 장부에서 빠진 팀원의 닉네임 */
  excludedNicknames: string[];
}

/**
 * 엔드포인트 (모두 Bearer, 팀이 없으면 NOT_IN_TEAM)
 *
 * GET  /welfare/overview                       -> WelfareOverviewDto
 * GET  /welfare/account                        -> WelfareAccountDto
 * POST /welfare/account/verified               -> WelfareAccountDto (PC가 인증 성공을 알림; 실패 횟수와 잠금이 풀린다.
 *                                                  카드 끝 4자리가 전과 다르면 그 사람의 내역과 캡처를 비운다)
 * DELETE /welfare/account                       -> WelfareAccountDto (인증 해제: 미인증으로 돌아간다. 내역과 캡처는 남고
 *                                                  전월 잔액은 지워진다. 로그인 실패 횟수와 잠금은 그대로다.
 *                                                  복후비 관리자는 FORBIDDEN, 인증돼 있지 않으면 그대로 200)
 *   --- 수집(PC -> 서버). 인증된 사람만. 잠긴 계정(blocked)은 WELFARE_REVERIFY_REQUIRED ---
 * GET  /welfare/collect/plan                   -> WelfareCollectPlanDto (blocked여도 200으로 blocked: true)
 * POST /welfare/collect                        -> WelfareCollectResultDto (welfareCollectUploadSchema)
 * POST /welfare/collect/capture                -> { ok: true }  (PNG가 아니거나 한도를 넘으면 WELFARE_UPLOAD_REJECTED 400)
 * POST /welfare/collect/failure                -> WelfareAccountDto (인증 전 실패도 받는다: 최초 인증의 LOGIN_FAILED)
 *   --- 아래는 인증됐고(잠기지 않았고) 전월 잔액이 기입된 사람만
 *       (WELFARE_NOT_VERIFIED 403 / WELFARE_REVERIFY_REQUIRED 403 / WELFARE_BALANCE_PENDING 403) ---
 * GET  /welfare/transactions?from=&to=         -> WelfareTransactionsDto
 * POST /welfare/transactions/ack               -> { ok: true }   (신규 내역을 확인함으로 표시)
 * GET  /welfare/summary                        -> WelfareSummaryDto
 * GET  /welfare/calendar?month=                -> WelfareCalendarDto
 * GET  /welfare/captures?month=                -> WelfareCaptureDto
 * GET  /welfare/captures/image?month=          -> WelfareCaptureImageDto (없으면 WELFARE_CAPTURE_NOT_FOUND 404)
 * POST /welfare/captures/sign?month=           -> WelfareCaptureDto (이미 서명했으면 WELFARE_CAPTURE_SIGNED 409,
 *                                                  요청 전이거나 기한이 지났으면 WELFARE_CAPTURE_SIGN_CLOSED 409)
 * GET  /welfare/alarms                         -> WelfareAlarmsDto
 * PUT  /welfare/alarms                         -> WelfareAlarmsDto
 *   --- 복후비 관리자만 (아니면 FORBIDDEN; 본인 인증은 필요하고 잠긴 계정이면 WELFARE_REVERIFY_REQUIRED.
 *       전월 잔액 잠금은 적용되지 않는다) ---
 * GET  /welfare/admin/members                  -> WelfareAdminMembersDto
 * PUT  /welfare/admin/members/:userId/prev-balance -> WelfareAdminMembersDto (인증되지 않은 팀원이면 WELFARE_NOT_VERIFIED)
 * GET  /welfare/admin/credit                   -> WelfareCreditDto
 * PUT  /welfare/admin/credit                   -> WelfareCreditDto
 * GET  /welfare/admin/collect-status           -> WelfareCollectStatusDto
 * GET  /welfare/admin/ledger?month=            -> WelfareLedgerDto (취합에서 서명했거나 자동 서명된 팀원만 포함.
 *                                                  끝나지 않은 달이면 WELFARE_LEDGER_NOT_READY 409)
 * GET  /welfare/admin/ledger/status?month=     -> WelfareLedgerStatusDto
 * GET  /welfare/admin/collections              -> CollectionListDto (모든 달)
 * POST /welfare/admin/collections              -> WelfareLedgerStatusDto (welfareCollectionRequestSchema; 이하 그 취합의 달)
 * GET  /welfare/admin/collections/:id          -> CollectionDetailDto
 * GET  /welfare/admin/collections/:id/members/:userId -> WelfareCollectionMemberDto
 * GET  /welfare/admin/collections/:id/ledger/main -> CollectionLedgerDto (취합이 끝났을 때의 장부)
 * PUT  /welfare/admin/collections/:id/deadline -> WelfareLedgerStatusDto
 * POST /welfare/admin/collections/:id/recall   -> WelfareLedgerStatusDto
 * GET  /welfare/admin/slack                    -> WelfareSlackDto
 * PUT  /welfare/admin/slack                    -> WelfareSlackDto (확인 실패면 WELFARE_SLACK_TOKEN_INVALID 400, 기존 설정 유지)
 * DELETE /welfare/admin/slack                  -> WelfareSlackDto (팀 토큰을 지우고 기본 봇으로 돌아간다)
 *   --- 팀 관리자만 ---
 * POST /teams/mine/welfare-manager             -> TeamDto
 */
