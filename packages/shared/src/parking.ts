import { z } from 'zod';

/**
 * 주차 할인권 계약. 팀이 있어야 쓸 수 있다(없으면 NOT_IN_TEAM). 모든 요청은 Bearer.
 *
 * 역할: 팀마다 주차 관리자가 정확히 한 명 있다(teams.parking_manager_user_id). 규칙은 복후비·자산 관리자와 같다:
 * 팀을 만든 사람이 처음 맡고, 팀 관리자가 POST /teams/mine/parking-manager 로 팀원(자신 포함)에게 지정하며,
 * 맡은 사람이 팀을 나가면 팀 관리자(관리자가 나가면 넘겨받는 사람)에게 간다. 팀 관리자 양도로는 바뀌지 않는다.
 *
 * 계정: 아이파킹 멤버스 로그인은 주차 관리자의 PC(Deeri 전용 브라우저 프로필)에만 있다. 서버는 로그인을 모른다.
 * 주차 관리자의 앱이 "인증됐다 / 풀렸다 / 해제했다"와 그때 읽은 할인권 현황을 서버에 올리고, 팀원은 그것을 본다.
 * - none: 인증한 적이 없다(또는 해제했다) / verified: 인증됨 / expired: 로그인이 풀려 다시 인증해야 한다.
 * - verified가 아니면 신청할 수 없다(PARKING_NOT_VERIFIED). 이미 낸 신청은 그대로 남는다.
 * - 주차 관리자가 바뀌면 계정 상태와 현황을 지운다(none): 새 관리자가 자기 PC에서 다시 인증한다.
 *
 * 신청: 팀원이 차량번호와 할인권, 그리고 메모가 될 네 칸(사용 부서, 사용자명, 업체명, 사용 사유)을 적어 낸다.
 * 서버는 아이파킹에 아무것도 보내지 않는다. 주차 관리자가 승인하면 그 사람의 앱이 아이파킹에 할인권과 메모를 적용하고
 * 서버에 승인을 알린다. 반려는 사유와 함께 남는다. 대기 중인 신청은 낸 사람이 취소할 수 있다(지워진다).
 * - 메모는 서버가 parkingMemo()로 만들어 신청에 적어 둔다: 주차 관리자가 보는 글과 아이파킹에 들어가는 글이 같다.
 * - 승인·반려된 신청은 낸 사람이 "내 신청"을 열어 볼 때까지 느낌표로 알린다(seen).
 *
 * 엔드포인트 -> 응답 data
 * GET    /parking/overview              -> ParkingOverviewDto
 * GET    /parking/status                -> ParkingStatusDto
 * PUT    /parking/account               -> ParkingStatusDto       (주차 관리자만; 인증됨 + 현황 올리기)
 * POST   /parking/account/expire        -> ParkingStatusDto       (주차 관리자만; 로그인이 풀렸다)
 * DELETE /parking/account               -> ParkingStatusDto       (주차 관리자만; 인증 해제)
 * POST   /parking/requests              -> ParkingRequestDto      (verified가 아니면 PARKING_NOT_VERIFIED 409,
 *                                                                  현황에 없는 할인권이면 PARKING_COUPON_UNKNOWN 409)
 * GET    /parking/requests/mine?page=   -> ParkingRequestPage     (내 신청, 새것부터. 보는 순간 seen이 된다)
 * POST   /parking/requests/cancel       -> { ok: true }           (내 대기 신청만; 아니면 PARKING_REQUEST_NOT_FOUND 404)
 * GET    /parking/requests?state=&page= -> ParkingRequestPage     (주차 관리자만; pending은 오래된 것부터, done은 새것부터)
 * GET    /parking/requests/item?id=    -> ParkingRequestDto      (주차 관리자만; 우리 팀 것이 아니면 PARKING_REQUEST_NOT_FOUND 404)
 * POST   /parking/requests/claim   {id}  -> ParkingRequestDto      (주차 관리자만; 아이파킹 적용을 시작하기 전에 '적용 중'으로 표시한다. 대기 중이 아니면 PARKING_REQUEST_CLOSED 409, 이미 적용 중이면 PARKING_REQUEST_APPLYING 409)
 * POST   /parking/requests/release {id}  -> ParkingRequestDto      (주차 관리자만; 적용되지 않았다: '적용 중' 표시를 지운다. 표시가 없던 대기 신청이면 그대로 돌려준다. 대기 중이 아니면 PARKING_REQUEST_CLOSED 409)
 *   '적용 중'인 신청은 취소(requests/cancel)와 반려(requests/reject)가 PARKING_REQUEST_APPLYING 409로 거절된다. 주차 관리자가 바뀌어도 표시는 남는다.
 *   승인(requests/approve)은 '적용 중'인 신청에만 된다: 표시가 없는 대기 신청이면 VALIDATION 400.
 * 적용 취소(주차 관리자만; 승인된 신청의 할인권을 아이파킹에서 취소하고 '취소됨'(revoked)으로 남긴다. 승인과 같은 순서다):
 * POST   /parking/requests/revoke/claim   {id} -> ParkingRequestDto (승인된 신청을 '취소 중'(revoking)으로 표시. 승인 상태가 아니면 PARKING_REQUEST_CLOSED 409, 이미 취소 중이면 PARKING_REQUEST_APPLYING 409)
 * POST   /parking/requests/revoke/release {id} -> ParkingRequestDto (취소되지 않았다: 표시를 지운다. 표시가 없던 승인 신청이면 그대로. 승인 상태가 아니면 PARKING_REQUEST_CLOSED 409)
 * POST   /parking/requests/revoke         {id} -> ParkingRequestDto ('취소 중'인 신청을 revoked로 바꾸고 취소한 사람·시각을 남긴다. 낸 사람에게는 안 본 결과(seen=false)가 된다. 표시가 없는 승인 신청이면 VALIDATION 400, 승인 상태가 아니면 PARKING_REQUEST_CLOSED 409)
 *   처리 내역(state=done)에는 approved, rejected, revoked가 모두 나온다. 주차 관리자가 바뀌어도 '취소 중' 표시는 남는다.
 * POST   /parking/requests/approve      -> ParkingRequestDto      (주차 관리자만; 대기 중이 아니면 PARKING_REQUEST_CLOSED 409)
 * POST   /parking/requests/reject       -> ParkingRequestDto      (주차 관리자만; 위와 같다)
 */

export const PARKING_LIMITS = {
  carNumberMax: 12,
  departmentMax: 20,
  userNameMax: 10,
  companyMax: 20,
  reasonMax: 20,
  rejectReasonMax: 60,
  /** 한 번의 신청으로 적용하는 할인권 개수(횟수)의 상한 */
  countMax: 10,
  /** 현황에 올릴 수 있는 할인권 종류 수 / 이름 길이 */
  couponsMax: 30,
  couponNameMax: 40,
  couponKeyMax: 64,
  placeNameMax: 60,
  /** 한 사람이 대기 중으로 둘 수 있는 신청 수 */
  pendingPerUserMax: 10,
  /** 목록 한 쪽의 줄 수 */
  pageSize: 5,
} as const;

/** 차량번호에서 아이파킹 검색에 쓰는 뒤 4자리를 꺼낸다. 숫자 4자리로 끝나지 않으면 null */
export function carNumberTail(carNumber: string): string | null {
  return /(\d{4})$/.exec(carNumber.replace(/\s+/g, ''))?.[1] ?? null;
}

export interface ParkingMemoParts {
  department: string;
  userName: string;
  company: string;
  reason: string;
}

const joinFilled = (parts: readonly string[], separator: string): string =>
  parts
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(separator);

/**
 * 아이파킹 '메모'에 넣는 글: `사용 부서 / 사용자명 - 업체명 / 사용 사유`. 빈칸은 구분자와 함께 빠진다.
 * 예: 부서와 사용자만 → "ABC / 박성준", 업체만 → "신도리코", 모두 비면 빈 문자열
 */
export function parkingMemo(parts: ParkingMemoParts): string {
  return joinFilled([parts.department, joinFilled([parts.userName, parts.company], ' - '), parts.reason], ' / ');
}

// ---------- 요청 ----------

const line = (max: number) => z.string().trim().max(max);

const couponSchema = z.object({
  /** 아이파킹이 할인권마다 붙인 키. 신청과 적용이 이 값으로 할인권을 가리킨다 */
  key: z.string().trim().min(1).max(PARKING_LIMITS.couponKeyMax),
  name: z.string().trim().min(1).max(PARKING_LIMITS.couponNameMax),
  /** 남은 수량. 수량이 숫자가 아니면(무제한 등) null */
  remaining: z.number().int().min(0).nullable(),
  usedToday: z.number().int().min(0).nullable(),
});
export type ParkingCouponDto = z.infer<typeof couponSchema>;

/** 주차 관리자의 앱이 아이파킹에서 읽어 올리는 현황 */
export const parkingAccountPushSchema = z.object({
  store: line(PARKING_LIMITS.placeNameMax),
  parkingLot: line(PARKING_LIMITS.placeNameMax),
  coupons: z.array(couponSchema).max(PARKING_LIMITS.couponsMax),
});
export type ParkingAccountPush = z.infer<typeof parkingAccountPushSchema>;

export const parkingRequestCreateSchema = z.object({
  carNumber: z
    .string()
    .trim()
    .max(PARKING_LIMITS.carNumberMax)
    .refine((value) => carNumberTail(value) !== null, '차량번호는 숫자 4자리로 끝나야 합니다.'),
  couponKey: z.string().trim().min(1).max(PARKING_LIMITS.couponKeyMax),
  /** 적용할 할인권 개수(아이파킹 적용 창의 '횟수') */
  count: z.number().int().min(1).max(PARKING_LIMITS.countMax),
  department: line(PARKING_LIMITS.departmentMax),
  userName: line(PARKING_LIMITS.userNameMax),
  company: line(PARKING_LIMITS.companyMax),
  reason: line(PARKING_LIMITS.reasonMax),
});
export type ParkingRequestCreate = z.infer<typeof parkingRequestCreateSchema>;

const pageNumber = z.coerce.number().int().min(1).max(10_000).default(1);

export const parkingMineQuerySchema = z.object({ page: pageNumber });
export type ParkingMineQuery = z.infer<typeof parkingMineQuerySchema>;

/** pending 승인 대기 / done 처리 내역(승인·반려) */
export const PARKING_LIST_STATES = ['pending', 'done'] as const;
export type ParkingListState = (typeof PARKING_LIST_STATES)[number];

export const parkingAdminQuerySchema = z.object({ state: z.enum(PARKING_LIST_STATES), page: pageNumber });
export type ParkingAdminQuery = z.infer<typeof parkingAdminQuerySchema>;

/** 신청 하나를 가리킨다: 취소(body)와 한 건 조회(query)에 쓴다. */
export const parkingRequestRefSchema = z.object({ id: z.string().min(1) });
export type ParkingRequestRef = z.infer<typeof parkingRequestRefSchema>;

/** 승인: 앱이 아이파킹에서 실제로 할인권을 적용한 차량번호(전체)를 함께 남긴다 */
export const parkingApproveSchema = z.object({
  id: z.string().min(1),
  appliedCarNumber: line(PARKING_LIMITS.carNumberMax).min(1),
});
export type ParkingApproveRequest = z.infer<typeof parkingApproveSchema>;

export const parkingRejectSchema = z.object({
  id: z.string().min(1),
  reason: line(PARKING_LIMITS.rejectReasonMax).min(1, '반려 사유를 적어 주세요.'),
});
export type ParkingRejectRequest = z.infer<typeof parkingRejectSchema>;

/** 주차 관리자 지정. 대상은 같은 팀의 팀원(자신 포함) */
export const parkingManagerAssignSchema = z.object({ userId: z.string().min(1) });
export type ParkingManagerAssignRequest = z.infer<typeof parkingManagerAssignSchema>;

// ---------- 응답 ----------

/** 팀의 아이파킹 계정 상태 (주차 관리자의 앱이 올린 것) */
export const PARKING_ACCOUNT_STATES = ['none', 'verified', 'expired'] as const;
export type ParkingAccountState = (typeof PARKING_ACCOUNT_STATES)[number];

export interface ParkingOverviewDto {
  isManager: boolean;
  /** 주차 관리자의 닉네임 (안내에 쓴다) */
  managerNickname: string;
  account: ParkingAccountState;
  /** 승인을 기다리는 신청 수. 주차 관리자가 아니면 0 */
  pendingCount: number;
  /** 승인·반려됐는데 내가 아직 보지 않은 내 신청 수 */
  unseenCount: number;
}

export interface ParkingStatusDto {
  account: ParkingAccountState;
  managerNickname: string;
  /** 현황. 인증한 적이 없으면(none) 빈 값이다 */
  store: string;
  parkingLot: string;
  coupons: ParkingCouponDto[];
  /** 주차 관리자의 앱이 아이파킹에서 읽은 ISO 시각. 올린 적이 없으면 null */
  fetchedAt: string | null;
}

export const PARKING_REQUEST_STATES = ['pending', 'approved', 'rejected', 'revoked'] as const;
export type ParkingRequestState = (typeof PARKING_REQUEST_STATES)[number];

/** 신청에 나오는 사람. 팀을 나간 사람은 신청과 함께 지워지므로 낸 사람은 항상 있다 */
export interface ParkingPersonDto {
  id: string;
  nickname: string;
  name: string | null;
}

export interface ParkingRequestDto {
  id: string;
  requester: ParkingPersonDto;
  carNumber: string;
  couponKey: string;
  /** 신청할 때의 할인권 이름 */
  couponName: string;
  /** 적용할 할인권 개수(횟수) */
  count: number;
  department: string;
  userName: string;
  company: string;
  reason: string;
  /** parkingMemo()로 만든 글. 승인하면 아이파킹 메모로 그대로 들어간다 */
  memo: string;
  state: ParkingRequestState;
  /**
   * 주차 관리자의 앱이 아이파킹에 적용을 시작했다(대기 중일 때만 true일 수 있다).
   * 적용이 끝났는지 앱이 알리지 못했으면 이 상태로 남는다: 주차 관리자가 아이파킹에서 확인해 승인으로 기록하거나 표시를 지워야 한다.
   */
  applying: boolean;
  /**
   * 주차 관리자의 앱이 아이파킹에서 적용 취소를 시작했다(승인 상태일 때만 true일 수 있다).
   * 끝났는지 앱이 알리지 못했으면 이 상태로 남는다: 주차 관리자가 아이파킹에서 확인해 취소됨으로 기록하거나 표시를 지워야 한다.
   */
  revoking: boolean;
  /** 적용을 취소한 시각과 사람 (revoked일 때만). 그 사람이 팀을 나갔으면 revokedBy는 null */
  revokedAt: string | null;
  revokedBy: ParkingPersonDto | null;
  /** 반려 사유 (rejected일 때만) */
  rejectReason: string | null;
  /** 할인권을 적용한 차량번호 (approved일 때만) */
  appliedCarNumber: string | null;
  createdAt: string;
  decidedAt: string | null;
  /** 승인·반려한 사람. 그 사람이 팀을 나갔으면 null */
  decidedBy: ParkingPersonDto | null;
  /** 낸 사람이 처리 결과를 봤는지. 대기 중이면 true */
  seen: boolean;
}

/** 목록 한 쪽. 범위를 벗어난 page는 마지막 쪽으로 맞춰서 돌려준다. */
export interface ParkingRequestPage {
  items: ParkingRequestDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}
