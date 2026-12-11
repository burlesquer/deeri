import { LOGIN_PAGE_MARKER } from './constants.js';

export interface PageSnapshot {
  url: string;
  /** 로그인 폼(아이디 칸과 로그인 버튼)이 화면에 있는지 */
  hasLoginForm: boolean;
}

/**
 * 지금 화면이 로그인 화면인지. 로그인 버튼을 누른 뒤에도 여기 있으면 로그인이 거절된 것이다.
 *
 * 주소에 로그인 화면 번호가 있고 로그인 폼도 그대로 있을 때만 그렇다고 본다.
 * 주소에 'login'이 들어 있다거나 제목에 '로그인'이 있다는 것만으로는 판단하지 않는다:
 * 성공한 로그인을 실패로 잘못 읽으면 앱이 그 사람의 계정을 잠그는 쪽으로 센다.
 */
export function isLoginPage(page: PageSnapshot): boolean {
  return page.url.includes(LOGIN_PAGE_MARKER) && page.hasLoginForm;
}

/** 내역 화면으로 갔는데 로그인 화면으로 튕겼는지(세션 만료) */
export function isSessionExpiredUrl(url: string): boolean {
  return url.includes(LOGIN_PAGE_MARKER);
}

/** 주소가 허용한 출처(스킴+호스트+포트)에 속하는지. 깨진 주소는 속하지 않는 것으로 본다. */
export function isAllowedOrigin(url: string, allowedOrigin: string): boolean {
  try {
    return new URL(url).origin === allowedOrigin;
  } catch {
    return false;
  }
}
