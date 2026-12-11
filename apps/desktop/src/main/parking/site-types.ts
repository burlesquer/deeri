import type { ParkingAccountPush } from '@deeri/shared';
import type { ParkingCar } from '../../common/parking';
import type { LoginWindow, SiteResult } from '../mailplug/site-types';

export const BROWSER_MISSING_MESSAGE = 'Chrome을 찾지 못했습니다. Chrome을 설치한 뒤 다시 시도해 주세요.';
export const BROWSER_BUSY_MESSAGE = '아이파킹 브라우저를 열지 못했습니다. 로그인 창이 열려 있으면 닫고 다시 시도해 주세요.';
export const SITE_ERROR_MESSAGE = '아이파킹에서 자료를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.';
export const SITE_CHANGED_MESSAGE = '아이파킹 화면이 바뀌어 읽지 못했습니다. 잠시 후 다시 시도해 주세요.';
export const SITE_SLOW_MESSAGE = '아이파킹이 응답하지 않습니다. 잠시 후 다시 시도해 주세요.';

/** 할인권 하나를 적용할 대상 */
export interface ParkingApplyJob {
  /** 차량번호 뒤 4자리 (검색어) */
  tail: string;
  /** 검색 결과에서 고를 차량번호 (전체) */
  carNumber: string;
  couponKey: string;
  /** 화면에 적혀 있어야 할 할인권 이름. 다르면 누르지 않는다. */
  couponName: string;
  /** 적용 창의 횟수 */
  count: number;
  memo: string;
}

/** 적용한 할인권을 취소할 대상 */
export interface ParkingCancelJob {
  tail: string;
  /** 할인권을 적용했던 차량번호 (전체) */
  carNumber: string;
  /** 할인 내역에서 찾을 할인권 이름 */
  couponName: string;
  /** 취소할 횟수 */
  count: number;
}

/**
 * 적용 결과. 확인 버튼을 누른 뒤 아이파킹의 답을 받지 못했으면 unsure:
 * 적용됐을 수도 있으므로 다시 누르지 않고 사람이 아이파킹에서 확인해야 한다.
 */
export type ApplyOutcome = { applied: true } | { applied: false; unsure: boolean; message: string };

/**
 * 아이파킹 멤버스 화면을 다루는 손. 사용자(주차 관리자)마다 전용 브라우저 프로필을 쓰고, 한 번에 한 가지 일만 한다.
 */
export interface ParkingSite {
  /** 홈 화면의 매장, 주차장, 할인권 잔여 수량 */
  status(userId: string): Promise<SiteResult<ParkingAccountPush>>;
  cars(userId: string, tail: string): Promise<SiteResult<readonly ParkingCar[]>>;
  apply(userId: string, job: ParkingApplyJob): Promise<SiteResult<ApplyOutcome>>;
  /** 적용한 할인권을 취소한다. 결과의 applied는 '취소를 마쳤다'는 뜻이다. */
  cancel(userId: string, job: ParkingCancelJob): Promise<SiteResult<ApplyOutcome>>;
  /** 자동화가 붙지 않은 브라우저 창을 아이파킹 로그인 화면으로 띄운다. 브라우저를 찾지 못하면 null */
  openLogin(userId: string): Promise<LoginWindow | null>;
  /** 그 사람의 브라우저 프로필(로그인)을 지운다. 지우지 못했으면 false */
  forget(userId: string): Promise<boolean>;
  close(): Promise<void>;
}
