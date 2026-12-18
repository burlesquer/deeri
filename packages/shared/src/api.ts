import type { Character } from './character.js';

/** 모든 API 응답이 쓰는 봉투 */
export type ApiResponse<T> =
  | { success: true; data: T; error: null }
  | { success: false; data: null; error: ApiError };

export interface ApiError {
  code: ErrorCode;
  message: string;
}

export const ERROR_CODES = [
  'VALIDATION',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
  'SLACK_ID_TAKEN',
  'SLACK_ID_UNKNOWN',
  'LOGIN_ID_TAKEN',
  'INVALID_CREDENTIALS',
  'VERIFICATION_INVALID',
  'VERIFICATION_EXPIRED',
  'VERIFICATION_TOKEN_INVALID',
  'TEAM_NOT_FOUND',
  'NOT_IN_TEAM',
  'ALREADY_IN_TEAM',
  'JOIN_REQUEST_NOT_FOUND',
  'SUCCESSOR_REQUIRED',
  'SLACK_SEND_FAILED',
  'WELFARE_NOT_VERIFIED',
  'WELFARE_BALANCE_PENDING',
  'WELFARE_SLACK_TOKEN_INVALID',
  'WELFARE_VERIFY_IN_PROGRESS',
  'WELFARE_VERIFY_LIMITED',
  'WELFARE_REVERIFY_REQUIRED',
  'WELFARE_BROWSER_NOT_FOUND',
  'WELFARE_UPLOAD_REJECTED',
  'WELFARE_CAPTURE_NOT_FOUND',
  'WELFARE_CAPTURE_SIGNED',
  'WELFARE_CAPTURE_SIGN_CLOSED',
  'WELFARE_LEDGER_NOT_READY',
  'ASSET_NOT_FOUND',
  'ASSET_SUBMIT_CLOSED',
  'ASSET_LIST_CHANGED',
  'ASSET_COLLECTION_ACTIVE',
  'ASSET_LEDGER_NOT_READY',
  'BOARD_POST_NOT_FOUND',
  'BOARD_COMMENT_NOT_FOUND',
  'SCHEDULE_NOT_FOUND',
  'PARKING_NOT_VERIFIED',
  'PARKING_COUPON_UNKNOWN',
  'PARKING_REQUEST_NOT_FOUND',
  'PARKING_REQUEST_CLOSED',
  'PARKING_REQUEST_APPLYING',
  'PARKING_REQUEST_LIMIT',
  'WEEKLY_REPORT_NOT_FOUND',
  'WEEKLY_REPORT_CLOSED',
  'WEEKLY_REPORT_CHANGED',
  'WEEKLY_REPORT_LOCKED',
  'WEEKLY_REPORT_LEDGER_NOT_READY',
  'COLLECTION_ACTIVE',
  'COLLECTION_NOT_FOUND',
  'COLLECTION_CLOSED',
  'COLLECTION_LEDGER_MISSING',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export type TeamRole = 'admin' | 'member';

export interface UserDto {
  id: string;
  loginId: string;
  /** 팀원에게 보이는 이름 */
  nickname: string;
  /** 이름(실명). 예전에 가입해 아직 입력하지 않은 사람은 null */
  name: string | null;
  slackId: string;
  character: Character;
  /**
   * welfareManager: 복후비 관리자인지 / assetManager: 자산 관리자인지 / parkingManager: 주차 관리자인지 /
   * weeklyReportManager: 주간보고서 관리자인지(이 값이 생기기 전의 서버는 내려 주지 않는다: 앱은 없으면 false로 읽는다). 팀 관리자(role)와 별개이며 한 사람이 여럿을 맡을 수 있다.
   * department: 부서명(예전 팀은 빈 문자열)
   */
  team: {
    id: string;
    department: string;
    name: string;
    code: string;
    role: TeamRole;
    welfareManager: boolean;
    assetManager: boolean;
    parkingManager: boolean;
    weeklyReportManager: boolean;
  } | null;
  /** 승인을 기다리는 가입 요청. 팀이 있으면 항상 null */
  pendingJoin: { teamId: string; teamDepartment: string; teamName: string; requestedAt: string } | null;
  /**
   * 앱 전체의 운영자인지. 서버 설정(OPERATOR_LOGIN_ID)으로만 정해지고 팀 역할과 무관하다(operator.ts).
   * 이 값이 생기기 전의 서버는 내려 주지 않는다: 앱은 없으면 false로 읽는다.
   */
  operator: boolean;
}

/** 다른 사람에게는 로그인 아이디를 내보내지 않는다. 닉네임과 슬랙 아이디로 구분한다. */
export interface JoinRequestDto {
  userId: string;
  nickname: string;
  slackId: string;
  character: Character;
  requestedAt: string;
}

/** 다른 사람에게는 로그인 아이디를 내보내지 않는다. 닉네임과 슬랙 아이디로 구분한다. */
export interface TeamMemberDto {
  id: string;
  nickname: string;
  /** 이름(실명). 아직 입력하지 않았으면 null */
  name: string | null;
  slackId: string;
  role: TeamRole;
  /** 복후비 관리자인지. 팀마다 정확히 한 명 */
  welfareManager: boolean;
  /** 자산 관리자인지. 팀마다 정확히 한 명 */
  assetManager: boolean;
  /** 주차 관리자인지. 팀마다 정확히 한 명 */
  parkingManager: boolean;
  /** 주간보고서 관리자인지. 팀마다 정확히 한 명 */
  weeklyReportManager: boolean;
  character: Character;
  joinedAt: string;
}

export interface TeamDto {
  id: string;
  /** 부서명. 예전 팀은 빈 문자열이고 관리자가 채울 수 있다 */
  department: string;
  name: string;
  code: string;
  members: TeamMemberDto[];
  /** 승인 대기 중인 가입 요청(오래된 순). 관리자에게만 채워지고 팀원에게는 빈 배열 */
  joinRequests: JoinRequestDto[];
}

/** 팀 찾기 결과. 팀 코드는 팀원에게만 공개되므로 여기에는 앞 두 글자만 남기고 가린 값이 온다. */
export interface TeamSummaryDto {
  id: string;
  department: string;
  name: string;
  /** 예: "K5****" */
  maskedCode: string;
  memberCount: number;
}

/**
 * 엔드포인트별 응답 data 모양.
 *
 * POST /auth/verification/request  -> VerificationRequestResult
 * POST /auth/verification/confirm  -> VerificationConfirmResult
 * POST /auth/login-id/check        -> { available: boolean }  (인증 토큰 필요; 틀리면 VERIFICATION_TOKEN_INVALID)
 * POST /auth/signup                -> SessionResult
 * POST /auth/login                 -> SessionResult
 * POST /auth/logout                -> { ok: true }            (Bearer)
 * POST /auth/password/reset        -> { ok: true }
 * GET  /me                         -> UserDto                 (Bearer)
 * PUT  /me/character               -> UserDto                 (Bearer)
 * PUT  /me/profile                 -> UserDto                 (Bearer; 닉네임)
 * PUT  /me/password                -> { ok: true }            (Bearer; 다른 세션은 모두 끊긴다)
 * POST /me/delete                  -> { ok: true }            (Bearer; 팀원이 있는 관리자인데 successorId가 없으면 SUCCESSOR_REQUIRED)
 * GET  /teams/search?q=&page=      -> TeamSearchResult        (Bearer; 부서명·팀명으로 검색, 코드는 가려서 반환, 쪽 단위)
 * GET  /teams/mine                 -> TeamDto                 (Bearer)
 * PUT  /teams/mine                 -> TeamDto                 (Bearer, 관리자만; 부서명·팀명 고치기)
 * POST /teams/join                 -> UserDto (pendingJoin 채워짐) (Bearer, 팀이 없는 사람만; 있으면 ALREADY_IN_TEAM 409)
 * POST /teams/join/cancel          -> UserDto                 (Bearer; 대기 요청이 없으면 JOIN_REQUEST_NOT_FOUND 404)
 * POST /teams/create               -> TeamDto                 (Bearer, 팀이 없는 사람만; 만든 사람이 관리자. 대기 요청은 취소된다)
 * POST /teams/mine/requests/approve -> TeamDto                (Bearer, 관리자만; 요청이 없으면 JOIN_REQUEST_NOT_FOUND 404)
 * POST /teams/mine/requests/reject  -> TeamDto                (Bearer, 관리자만)
 * POST /teams/mine/leave           -> UserDto                 (Bearer; 관리자인데 팀원이 있고 successorId가 없으면 SUCCESSOR_REQUIRED 409)
 * POST /teams/mine/transfer        -> TeamDto                 (Bearer, 관리자만; 복후비 관리자는 바뀌지 않는다)
 * POST /teams/mine/welfare-manager -> TeamDto                 (Bearer, 관리자만; 복후비 관리자 지정)
 * POST /teams/mine/asset-manager   -> TeamDto                 (Bearer, 관리자만; 자산 관리자 지정)
 * POST /teams/mine/parking-manager -> TeamDto                 (Bearer, 관리자만; 주차 관리자 지정)
 * POST /teams/mine/weekly-report-manager -> TeamDto           (Bearer, 관리자만; 주간보고서 관리자 지정)
 * 복리후생비(/welfare/*)는 welfare.ts, 팀 자산(/assets/*)은 assets.ts, 팀 게시판·일정(/board/*, /schedule/*)은 team-space.ts, 주차 할인권(/parking/*)은 parking.ts 참고
 * 공지(/notices), 의견 보내기(/feedback), 운영 화면(/operator/*)은 operator.ts 참고
 */
export interface VerificationRequestResult {
  expiresInSeconds: number;
  /** 슬랙 봇 토큰이 없는 개발 모드에서만 채워진다. 운영에서는 절대 내려가지 않는다. */
  devCode?: string;
}

export interface VerificationConfirmResult {
  verificationToken: string;
  expiresInSeconds: number;
}

export interface SessionResult {
  token: string;
  user: UserDto;
}

/** 팀 찾기 한 쪽. 범위를 벗어난 page는 마지막 쪽으로 맞춰서 돌려준다. */
export interface TeamSearchResult {
  items: TeamSummaryDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}
