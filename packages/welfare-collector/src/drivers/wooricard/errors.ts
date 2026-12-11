import type { CollectorFailure, CollectorFailureReason } from '@deeri/shared';
import { redactSecrets } from '../../lib/redact.js';

const MAX_DETAIL_LENGTH = 300;

/** 로그인 버튼을 누른 뒤에도 로그인 화면에 남아 있다. 다시 시도하지 않는다(계정 잠김 방지). */
export class LoginFailedError extends Error {
  constructor() {
    super('still on the login page after submitting');
    this.name = 'LoginFailedError';
  }
}

/** 끝 네 자리가 맞는 카드가 화면에 없다. */
export class CardNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CardNotFoundError';
  }
}

/** 이 PC에서 쓸 Chrome/Edge가 없다. 로그인은 시도하지 않았다. */
export class BrowserNotFoundError extends Error {
  constructor() {
    super('no Chrome or Edge installation found on this PC');
    this.name = 'BrowserNotFoundError';
  }
}

/** 그 밖의 모든 실패: 시간 초과, 화면 구조 변경, 세션 만료 등 */
export class SiteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SiteError';
  }
}

function reasonOf(error: unknown): CollectorFailureReason {
  if (error instanceof LoginFailedError) return 'LOGIN_FAILED';
  if (error instanceof CardNotFoundError) return 'CARD_NOT_FOUND';
  if (error instanceof BrowserNotFoundError) return 'BROWSER_NOT_FOUND';
  return 'SITE_ERROR';
}

/** 예외를 실패 결과로 바꾼다. 상세에 비밀 값이 섞여 있으면 가린다. */
export function toFailure(error: unknown, secrets: readonly string[]): CollectorFailure {
  const message = error instanceof Error ? error.message : 'unknown error';
  return {
    ok: false,
    reason: reasonOf(error),
    detail: redactSecrets(message, secrets).slice(0, MAX_DETAIL_LENGTH),
  };
}
