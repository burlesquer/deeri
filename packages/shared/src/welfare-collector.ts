import { z } from 'zod';

/**
 * 우리카드 수집기(@deeri/welfare-collector)가 주고받는 값.
 *
 * 수집은 서버가 아니라 Deeri를 설치한 사람의 PC에서, 본인 계정으로만 한다.
 * 우리카드 아이디/비밀번호는 그 PC 밖으로 나가지 않는다(서버로도 보내지 않는다).
 * PC는 수집한 결과(내역, 캡처)만 서버에 올린다.
 */

export const collectorCredentialsSchema = z.object({
  loginId: z.string().min(1),
  password: z.string().min(1),
  cardSuffix: z.string().regex(/^\d{4}$/),
});
export type CollectorCredentials = z.infer<typeof collectorCredentialsSchema>;

/**
 * LOGIN_FAILED: 아이디/비밀번호가 틀렸다(우리카드에 실패 횟수가 쌓인다. 절대 자동으로 다시 시도하지 않는다)
 * CARD_NOT_FOUND: 끝 4자리 카드가 없다
 * SITE_ERROR: 그 밖의 모든 것(시간 초과, 화면 구조 변경, 세션 만료 등)
 * BROWSER_NOT_FOUND: 이 PC에서 쓸 Chrome/Edge를 찾지 못했다(로그인 시도 전)
 */
export const COLLECTOR_FAILURE_REASONS = ['LOGIN_FAILED', 'CARD_NOT_FOUND', 'SITE_ERROR', 'BROWSER_NOT_FOUND'] as const;
export type CollectorFailureReason = (typeof COLLECTOR_FAILURE_REASONS)[number];

export interface CollectorFailure {
  ok: false;
  reason: CollectorFailureReason;
  /** 로그용 상세. 아이디/비밀번호/카드번호는 절대 담지 않는다. */
  detail: string;
}

/** 결제 한 건. 서버에 올리는 모양이기도 하다. */
export const collectedItemSchema = z.object({
  approvalNo: z.string().min(1).max(40),
  /** YYYY-MM-DD */
  date: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
  merchant: z.string().max(200),
  /** 승인금액 - 취소금액. 0 이하(전액 취소)는 수집기가 걸러서 내보내지 않는다. */
  amount: z.number().int().positive().max(1_000_000_000),
  category: z.string().max(100).nullable(),
});
export type CollectedItem = z.infer<typeof collectedItemSchema>;

export interface CollectorCollectRequest {
  credentials: CollectorCredentials;
  /** YYYY-MM */
  month: string;
  /** YYYY-MM-DD (KST). month가 이번 달이면 조회 끝 날짜로 쓴다. */
  today: string;
  /** 이미 업종을 아는 승인번호. 가맹점 상세를 다시 조회하지 않는다. */
  knownApprovalNos: readonly string[];
}

export interface CollectorCaptureRequest {
  credentials: CollectorCredentials;
  month: string;
  today: string;
}

/** 로그인되고, 끝 4자리 카드가 실제로 선택되고, 이용내역 조회까지 성공했다. */
export type CollectorVerifyResult = { ok: true } | CollectorFailure;
export type CollectorCollectResult = { ok: true; items: CollectedItem[] } | CollectorFailure;
export type CollectorCaptureResult = { ok: true; png: Uint8Array } | CollectorFailure;
