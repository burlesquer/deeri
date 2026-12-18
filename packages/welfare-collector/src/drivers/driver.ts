import type {
  CollectedItem,
  CollectorCaptureRequest,
  CollectorCaptureResult,
  CollectorCollectMonthsRequest,
  CollectorCollectRequest,
  CollectorCollectResult,
  CollectorCredentials,
  CollectorFailure,
  CollectorVerifyResult,
} from '@deeri/shared';

/** 여러 달을 수집하는 동안 드라이버가 진행을 알리는 곳 */
export interface MonthSink {
  /** 이 달의 조회를 시작한다. */
  started(month: string): void;
  /** 이 달을 다 읽었다. false면 남은 달은 하지 않는다. */
  done(month: string, items: CollectedItem[]): Promise<boolean>;
}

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
  /** 한 번 로그인해서 months를 순서대로 수집한다. 한 달이라도 실패하면 거기서 멈춘다. */
  collectMonths(
    request: CollectorCollectMonthsRequest,
    sink: MonthSink,
    signal: AbortSignal,
  ): Promise<{ ok: true } | CollectorFailure>;
  capture(request: CollectorCaptureRequest, signal: AbortSignal): Promise<CollectorCaptureResult>;
}
