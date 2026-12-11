/** 우리카드 기업 로그인 화면 */
export const LOGIN_URL = 'https://pc.wooricard.com/dcpc/yh2/bp/bmm/bmm01/H2BMM201S01.do';
/** 법인카드 승인내역 조회 화면 */
export const HISTORY_URL = 'https://pc.wooricard.com/dcpc/yh2/bp/bcv/bcv04/apvhisinq/H2BCV204S01.do';
/** 가맹점 상세(업종) 조회. 내역 화면 안에서 같은 출처로 호출한다. */
export const MERCHANT_INFO_PATH = '/dcpc/yh2/bcv/bcv04/apvhisinq/searchMchInfo.pwkjson';

/** 아이디·비밀번호를 넣어도 되는 유일한 출처. 화면이 여기가 아니면 아무것도 입력하지 않는다. */
export const ALLOWED_ORIGIN = 'https://pc.wooricard.com';

/** 로그인 화면 주소에 들어 있는 화면 번호. 로그인 화면에 머물러 있는지 볼 때 쓴다. */
export const LOGIN_PAGE_MARKER = 'H2BMM201S01';
/** 보안 프로그램 설치 안내 화면. 이쪽으로 넘어가는 문서 요청은 끊는다. */
export const SECURITY_REDIRECT_MARKER = 'H1MMB205';

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36';
export const ACCEPT_LANGUAGE = 'ko-KR,ko;q=0.9';
export const VIEWPORT = { width: 1920, height: 1080 } as const;
/** Chrome과 Edge(둘 다 Chromium)에서 똑같이 통하는 실행 인자만 쓴다. */
export const LAUNCH_ARGS: readonly string[] = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-blink-features=AutomationControlled',
  '--window-size=1920,1080',
  '--lang=ko-KR',
];
