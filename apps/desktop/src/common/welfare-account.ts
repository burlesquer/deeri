import { WELFARE_LIMITS, type WelfareAccountDto, type WelfareVerifyFailure } from '@deeri/shared';

/**
 * 계정 화면이 받는 값: 서버의 계정 상태에 이 PC의 상태를 덧씌운 것. (순수 계산)
 * 인증은 이 PC에서 하므로 "인증 중"과 "마지막 실패"는 서버가 아니라 메인 프로세스가 안다.
 */
export interface WelfareAccountView extends WelfareAccountDto {
  /** 이 PC에 우리카드 계정이 (암호화되어) 저장돼 있는지. false면 이 PC는 수집하지 않는다. */
  hasLocalCredentials: boolean;
}

/** 메인 프로세스가 사용자별로 들고 있는 이 PC의 상태 */
export interface LocalAccountState {
  verifying: boolean;
  lastFailure: WelfareAccountDto['lastFailure'];
  hasLocalCredentials: boolean;
}

const MASK_VISIBLE = 2;

/** 서버로 보내는 아이디: 앞 2글자만 남기고 가린다. 별은 적어도 하나 붙는다. */
export function maskCardLoginId(loginId: string): string {
  const stars = Math.min(Math.max(loginId.length - MASK_VISIBLE, 1), WELFARE_LIMITS.cardLoginIdMax);
  return loginId.slice(0, MASK_VISIBLE) + '*'.repeat(stars);
}

/** 잠기기 전까지 남은 로그인 시도 수 */
export const remainingLoginTries = (loginFailures: number): number =>
  Math.max(WELFARE_LIMITS.loginFailuresBeforeBlock - loginFailures, 0);

/** 잠긴 계정의 계정 화면에 크게 보여 주는 경고 */
export const BLOCKED_WARNING =
  '우리카드 로그인에 3번 실패해 수집을 멈췄습니다. 비밀번호를 확인하고 재인증해 주세요. 계속 틀리면 우리카드 계정이 잠길 수 있습니다.';
/** 서버에는 인증돼 있는데 이 PC에 계정이 없을 때 (새 PC, 재설치) */
export const NO_LOCAL_CREDENTIALS_NOTICE = '이 PC에는 계정이 저장되어 있지 않습니다. 수집하려면 재인증해 주세요.';

/** 인증 전의 계정 화면 맨 위 한 줄 */
export const VERIFY_PROMPT = '우리카드 계정을 인증해 주세요.';
/** 인증 버튼 왼쪽의 짧은 한 줄 */
export const STORED_HERE_NOTE = '이 PC에만 저장됩니다';
/** 인증이 진행되는 동안의 한 줄 */
export const VERIFYING_NOTE = '1~2분쯤 걸립니다. 창을 닫아도 계속됩니다.';
/** 인증 폼 아래 "자세히"를 펼치면 보이는 설명. 평소에는 접혀 있다. */
export const VERIFY_DETAILS: readonly string[] = [
  '이 PC에서 우리카드에 로그인해 이용내역을 확인합니다.',
  '아이디와 비밀번호는 서버로 보내지 않습니다.',
  '수집은 Deeri가 켜져 있을 때 이 PC에서 합니다.',
];

const LOGIN_FAILED_MESSAGE = '아이디 또는 비밀번호가 맞지 않습니다.';

const FAILURE_MESSAGES: Readonly<Record<Exclude<WelfareVerifyFailure, 'LOGIN_FAILED'>, string>> = {
  CARD_NOT_FOUND: '카드번호 끝 4자리와 맞는 카드를 찾지 못했습니다. 카드번호를 확인해 주세요.',
  SITE_ERROR: '우리카드 사이트에서 확인하지 못했습니다. 잠시 뒤에 다시 시도해 주세요.',
  BROWSER_NOT_FOUND: 'Chrome 또는 Edge가 설치되어 있어야 합니다.',
};

/**
 * 인증 실패 문구. 로그인 실패면 서버가 센 연속 실패 횟수로 남은 시도를 알려 준다.
 * 서버에 알리지 못해 횟수를 모르면(loginFailures null) 남은 시도는 적지 않는다.
 */
export function verifyFailureMessage(reason: WelfareVerifyFailure, loginFailures: number | null): string {
  if (reason !== 'LOGIN_FAILED') return FAILURE_MESSAGES[reason];
  if (loginFailures === null) return LOGIN_FAILED_MESSAGE;
  const left = remainingLoginTries(loginFailures);
  return left > 0
    ? `${LOGIN_FAILED_MESSAGE} ${left}번 더 틀리면 수집이 멈춥니다.`
    : `${LOGIN_FAILED_MESSAGE} ${BLOCKED_WARNING}`;
}

/**
 * 잠기기 전, 로그인 실패가 쌓여 있을 때의 안내(자동 수집에서 틀린 것도 포함한다). 실패가 없거나 이미 잠겼으면 null
 */
export function loginFailuresNotice(loginFailures: number): string | null {
  const left = remainingLoginTries(loginFailures);
  if (loginFailures <= 0 || left <= 0) return null;
  return `우리카드 로그인에 ${loginFailures}번 실패했습니다. ${left}번 더 틀리면 수집이 멈춥니다.`;
}

/** 수집 상태 탭 등에서 쓰는 짧은 이유 */
export const FAILURE_REASON_LABELS: Readonly<Record<WelfareVerifyFailure, string>> = {
  LOGIN_FAILED: '로그인 실패',
  CARD_NOT_FOUND: '카드를 찾지 못함',
  SITE_ERROR: '우리카드 사이트 오류',
  BROWSER_NOT_FOUND: 'Chrome/Edge 없음',
};

/** 서버 계정 상태에 이 PC의 상태를 덧씌운다. 서버가 주는 verifying과 lastFailure는 쓰지 않는다. */
export function accountView(server: WelfareAccountDto, local: LocalAccountState): WelfareAccountView {
  const settled = server.status === 'verifying' ? (server.verified ? 'verified' : 'none') : server.status;
  return {
    ...server,
    status: local.verifying ? 'verifying' : settled,
    lastFailure: local.lastFailure,
    hasLocalCredentials: local.hasLocalCredentials,
  };
}

/** 인증 해제 확인 창의 제목과 내용 */
export const UNVERIFY_TITLE = '우리카드 인증을 해제할까요?';
export const UNVERIFY_LABEL = '인증 해제';
export const UNVERIFY_DETAILS: readonly string[] = [
  '이 PC의 우리카드 계정을 지우고 수집을 멈춥니다.',
  '미인증으로 돌아갑니다. 사용내역과 알림이 잠기고, 장부와 서명 대상에서 빠집니다.',
  '이미 수집한 결제내역과 캡처는 그대로 남습니다.',
  '다시 인증하면 전월 잔액을 새로 받아야 합니다.',
];
/** 복후비 관리자의 꺼진 인증 해제 버튼 아래 안내 */
export const MANAGER_CANNOT_UNVERIFY_NOTICE =
  '복후비 관리자는 인증을 해제할 수 없습니다. 관리자 설정에서 권한을 다른 팀원에게 넘긴 뒤 해제해 주세요.';

/** hidden: 버튼 없음 / manager: 꺼진 버튼과 안내 / available: 누를 수 있음 */
export type UnverifyOption = 'hidden' | 'manager' | 'available';

/**
 * 계정 화면의 인증 해제 버튼. 메일플러그·아사나와 같이 정상으로 인증된 화면에만 보인다:
 * 잠겼거나, 이 PC에 계정이 없어 다시 인증해야 하거나, 인증하는 중이면 숨긴다.
 * 복후비 관리자는 권한을 넘기기 전에는 해제할 수 없다(서버도 거부한다).
 */
export function unverifyOption(
  account: Pick<WelfareAccountView, 'status' | 'verified' | 'hasLocalCredentials'> | null,
  isManager: boolean,
): UnverifyOption {
  if (!account || account.verified === null || account.status !== 'verified' || !account.hasLocalCredentials) return 'hidden';
  return isManager ? 'manager' : 'available';
}
