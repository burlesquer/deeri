import type { ErrorCode } from '@deeri/shared';

/** 아사나 호출의 실패. 서버를 거치지 않으므로 서버 오류 코드에는 없다. */
export type AsanaErrorCode =
  /** 이 PC에 쓸 수 있는 토큰이 없다 */
  | 'ASANA_NOT_VERIFIED'
  /** 아사나가 토큰을 받아 주지 않았다 */
  | 'ASANA_TOKEN_INVALID'
  /** 그 시간에 이미 다른 회의가 있다 */
  | 'ASANA_CONFLICT'
  | 'ASANA_FORBIDDEN'
  | 'ASANA_UNAVAILABLE';

/** 메일플러그 연차의 실패. 서버를 거치지 않으므로 서버 오류 코드에는 없다. */
export type MailplugErrorCode =
  /** 이 PC에서 메일플러그에 로그인한 적이 없다 */
  | 'MAILPLUG_NOT_VERIFIED'
  /** 메일플러그 로그인이 풀렸다 */
  | 'MAILPLUG_EXPIRED'
  /** 로그인 창이 열려 있어 지금은 할 수 없다 */
  | 'MAILPLUG_BUSY'
  | 'MAILPLUG_FAILED';

/** 주차 할인권의 실패 가운데 이 PC(주차 관리자의 아이파킹 로그인)에서 나는 것 */
export type ParkingErrorCode =
  /** 이 PC의 아이파킹 로그인이 풀렸다 */
  | 'PARKING_EXPIRED'
  /** 로그인 창이 열려 있어 지금은 할 수 없다 */
  | 'PARKING_BUSY'
  | 'PARKING_FAILED';

/** 서버 오류 코드에 더해, 서버에 닿지 못했거나 응답을 해석할 수 없는 경우를 나타내는 코드 */
export type ClientErrorCode = ErrorCode | 'NETWORK' | AsanaErrorCode | MailplugErrorCode | ParkingErrorCode;

export interface ClientError {
  code: ClientErrorCode;
  message: string;
}

/** IPC 경계를 넘는 모든 요청의 결과 봉투 */
export type Result<T> = { ok: true; data: T } | { ok: false; error: ClientError };

export const NETWORK_ERROR_MESSAGE = '서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.';
export const VALIDATION_FALLBACK_MESSAGE = '입력값을 확인해 주세요.';

export const NETWORK_ERROR_DEV_HINT =
  '서버가 꺼져 있을 수 있습니다. (개발 중이라면 npm run dev:server 를 먼저 실행하세요)';

/** 오류 안내에 보여 줄 줄들. 개발 실행에서 서버에 닿지 못했을 때만 둘째 줄이 붙는다. */
export function errorLines(error: ClientError, isDev: boolean): readonly string[] {
  return error.code === 'NETWORK' && isDev ? [error.message, NETWORK_ERROR_DEV_HINT] : [error.message];
}

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });

export const fail = (code: ClientErrorCode, message: string): Result<never> => ({
  ok: false,
  error: { code, message },
});

export const networkFailure = (): Result<never> => fail('NETWORK', NETWORK_ERROR_MESSAGE);
