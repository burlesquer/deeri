import type {
  ParkingAdminQuery,
  ParkingMineQuery,
  ParkingOverviewDto,
  ParkingRejectRequest,
  ParkingRequestCreate,
  ParkingRequestDto,
  ParkingRequestPage,
  ParkingRequestRef,
  ParkingStatusDto,
} from '@deeri/shared';
import type { ParkingAccountView, ParkingApproveInput, ParkingCar, ParkingCarsQuery } from './parking';
import type { Result } from './result';

/** `window.deeri.parking`: 주차 할인권. 팀이 있어야 쓸 수 있다. 엔드포인트는 @deeri/shared parking.ts의 문서 주석을 따른다. */
export interface ParkingApi {
  /** 메뉴의 느낌표·잠금·배지에 쓰는 요약 */
  overview(): Promise<Result<ParkingOverviewDto>>;
  /** 할인권 현황(잔여, 금일 사용). 주차 관리자가 열면 아이파킹에서 새로 읽어 올린 뒤 돌려준다. */
  status(input: { force: boolean }): Promise<Result<ParkingStatusDto>>;
  /** 여기부터 계정은 주차 관리자만 쓴다. */
  account(): Promise<Result<ParkingAccountView>>;
  /** 로그인 창을 띄운다. 로그인 결과는 onChanged로 알려 온다. */
  login(): Promise<Result<ParkingAccountView>>;
  cancelLogin(): Promise<Result<ParkingAccountView>>;
  /** 「로그인 완료」: 로그인 창을 닫게 하고 로그인을 확인한다. */
  finishLogin(): Promise<Result<ParkingAccountView>>;
  createRequest(input: ParkingRequestCreate): Promise<Result<ParkingRequestDto>>;
  /** 내 신청. 받는 순간 처리 결과를 본 것으로 친다. */
  myRequests(input: ParkingMineQuery): Promise<Result<ParkingRequestPage>>;
  cancelRequest(input: ParkingRequestRef): Promise<Result<{ ok: true }>>;
  /** 여기부터는 주차 관리자만 쓴다. */
  requests(input: ParkingAdminQuery): Promise<Result<ParkingRequestPage>>;
  /** 아이파킹에서 차량번호 뒤 4자리로 입차 차량을 찾는다. 뒤 4자리가 같고 할인권을 적용할 수 있는 차만 온다. */
  cars(input: ParkingCarsQuery): Promise<Result<readonly ParkingCar[]>>;
  /**
   * 아이파킹에 할인권과 메모를 적용하고 승인으로 남긴다. 적용 결과를 확인하지 못했으면 신청이 '적용 중'(applying)으로 남고 실패한다:
   * 그 신청에는 다시 적용하지 않는다(PARKING_REQUEST_APPLYING). 아래 둘 가운데 하나로 사람이 마무리한다.
   */
  approve(input: ParkingApproveInput): Promise<Result<ParkingRequestDto>>;
  reject(input: ParkingRejectRequest): Promise<Result<ParkingRequestDto>>;
  /** '적용 중'인 신청: 아이파킹에서 적용된 것을 확인했다. 아이파킹은 건드리지 않고 승인으로만 기록한다. */
  recordApplied(input: ParkingApproveInput): Promise<Result<ParkingRequestDto>>;
  /** '적용 중'인 신청: 적용되지 않았다. 표시를 지워 다시 대기로 돌린다. */
  releaseApplying(input: ParkingRequestRef): Promise<Result<ParkingRequestDto>>;
  /**
   * 적용 취소: 승인된 신청의 할인권을 아이파킹에서 (신청한 개수만큼) 취소하고 '취소됨'(revoked)으로 남긴다.
   * 결과를 확인하지 못했으면 신청이 '취소 중'(revoking)으로 남고 실패한다: 다시 취소하지 않고 아래 둘 가운데 하나로 사람이 마무리한다.
   */
  revoke(input: ParkingRequestRef): Promise<Result<ParkingRequestDto>>;
  /** '취소 중'인 신청: 아이파킹에서 취소된 것을 확인했다. 아이파킹은 건드리지 않고 취소됨으로만 기록한다. */
  recordRevoked(input: ParkingRequestRef): Promise<Result<ParkingRequestDto>>;
  /** '취소 중'인 신청: 취소되지 않았다. 표시를 지워 다시 승인 상태로 돌린다. */
  releaseRevoking(input: ParkingRequestRef): Promise<Result<ParkingRequestDto>>;
  onChanged(listener: () => void): () => void;
}
