import {
  PARKING_LIMITS,
  type ParkingAccountState,
  type ParkingCouponDto,
  type ParkingOverviewDto,
  type ParkingRequestDto,
  type ParkingRequestPage,
  type ParkingStatusDto,
} from '@deeri/shared';
import { z } from 'zod';

/**
 * 주차 할인권(아이파킹 멤버스). 아이파킹 로그인은 주차 관리자 PC의 Deeri 전용 브라우저 프로필에만 남는다:
 * 아이디와 비밀번호는 아이파킹 로그인 창에 직접 넣고, Deeri는 보지도 저장하지도 않는다.
 * 주차 관리자의 앱이 읽은 할인권 현황만 Deeri 서버에 올라가 팀원이 본다. (계약은 @deeri/shared parking.ts)
 */
export const IPARKING_HOME_URL = 'http://members.iparking.co.kr/#!';

/** 이 PC의 아이파킹 로그인 상태. expired는 로그인이 풀려 다시 로그인해야 한다는 뜻이다. */
export type ParkingLocalStatus = ParkingAccountState;
/** 로그인 진행: browser 로그인 창이 열려 있다 / checking 창이 닫혀 로그인을 확인하고 있다 */
export type ParkingLoginPhase = 'idle' | 'browser' | 'checking';

/** 계정 화면(주차 관리자만 본다) */
export interface ParkingAccountView {
  status: ParkingLocalStatus;
  phase: ParkingLoginPhase;
  /** 방금 끝난 로그인 시도가 실패한 이유. 없으면 null */
  problem: string | null;
  verified: {
    store: string;
    parkingLot: string;
    /** ISO 시각 */
    verifiedAt: string;
    /** 마지막으로 로그인이 살아 있음을 확인한 ISO 시각 */
    checkedAt: string;
  } | null;
}

/** 아이파킹에서 찾은 입차 차량 */
export interface ParkingCar {
  carNumber: string;
  /** 입력한 뒤 4자리와 정확히 같은 차인지 (아니면 아이파킹이 덧붙인 비슷한 번호) */
  exact: boolean;
  /** 입차 시각 (아이파킹이 준 글자 그대로) */
  enteredAt: string;
  /** 할인을 적용할 수 있는 차인지 */
  selectable: boolean;
}

export const parkingCarsQuerySchema = z.object({ tail: z.string().regex(/^\d{4}$/) });
export type ParkingCarsQuery = z.infer<typeof parkingCarsQuerySchema>;

/** 승인: 신청과, 관리자가 고른 입차 차량 */
export const parkingApproveInputSchema = z.object({
  id: z.string().min(1),
  carNumber: z.string().trim().min(1).max(PARKING_LIMITS.carNumberMax),
});
export type ParkingApproveInput = z.infer<typeof parkingApproveInputSchema>;

export type {
  ParkingCouponDto,
  ParkingOverviewDto,
  ParkingRequestDto,
  ParkingRequestPage,
  ParkingStatusDto,
};
