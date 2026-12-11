import type {
  CollectorCaptureRequest,
  CollectorCaptureResult,
  CollectorCollectRequest,
  CollectorCollectResult,
  CollectorCredentials,
  CollectorVerifyResult,
} from '@deeri/shared';

/**
 * 카드사 사이트를 실제로 다루는 부분. 작업 하나가 메서드 호출 하나다.
 *
 * - 실패 이유를 알면 `{ ok: false, reason, detail }`로 돌려준다. 던진 예외는 SITE_ERROR로 처리된다.
 * - signal이 중단되면(시간 초과·종료) 하던 일을 멈추고 브라우저를 닫아야 한다.
 * - 받은 아이디/비밀번호는 호출이 끝나면 어디에도 남기지 않는다.
 * - 로그인은 작업마다 정확히 한 번만 시도한다.
 */
export interface Driver {
  verify(credentials: CollectorCredentials, signal: AbortSignal): Promise<CollectorVerifyResult>;
  collect(request: CollectorCollectRequest, signal: AbortSignal): Promise<CollectorCollectResult>;
  capture(request: CollectorCaptureRequest, signal: AbortSignal): Promise<CollectorCaptureResult>;
}
