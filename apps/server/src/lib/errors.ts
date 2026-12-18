import type { ErrorCode } from '@deeri/shared';

interface ErrorSpec {
  status: number;
  message: string;
}

/** 에러 코드별 HTTP 상태와 사용자에게 보여 줄 기본 문구 */
export const ERROR_SPECS: Readonly<Record<ErrorCode, ErrorSpec>> = {
  VALIDATION: { status: 400, message: '입력값을 확인해 주세요.' },
  UNAUTHORIZED: { status: 401, message: '로그인이 필요합니다.' },
  FORBIDDEN: { status: 403, message: '권한이 없습니다.' },
  NOT_FOUND: { status: 404, message: '찾을 수 없습니다.' },
  RATE_LIMITED: { status: 429, message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
  SLACK_ID_TAKEN: { status: 409, message: '이미 가입된 슬랙 계정입니다.' },
  SLACK_ID_UNKNOWN: { status: 404, message: '가입되지 않은 슬랙 계정입니다.' },
  LOGIN_ID_TAKEN: { status: 409, message: '이미 사용 중인 아이디입니다.' },
  INVALID_CREDENTIALS: { status: 401, message: 'ID 또는 비밀번호가 올바르지 않습니다.' },
  VERIFICATION_INVALID: { status: 400, message: '인증번호가 올바르지 않습니다.' },
  VERIFICATION_EXPIRED: {
    status: 400,
    message: '인증번호가 만료되었습니다. 다시 요청해 주세요.',
  },
  VERIFICATION_TOKEN_INVALID: {
    status: 400,
    message: 'Slack 인증이 만료되었습니다. 처음부터 다시 인증해 주세요.',
  },
  TEAM_NOT_FOUND: { status: 404, message: '팀을 찾을 수 없습니다.' },
  NOT_IN_TEAM: { status: 404, message: '소속된 팀이 없습니다.' },
  ALREADY_IN_TEAM: { status: 409, message: '이미 팀에 소속되어 있습니다.' },
  JOIN_REQUEST_NOT_FOUND: { status: 404, message: '대기 중인 가입 요청이 없습니다.' },
  SUCCESSOR_REQUIRED: {
    status: 409,
    message: '팀원이 남아 있습니다. 관리자를 넘겨받을 팀원을 선택해 주세요.',
  },
  SLACK_SEND_FAILED: {
    status: 502,
    message: 'Slack으로 인증번호를 보내지 못했습니다. 슬랙 멤버 아이디를 확인해 주세요.',
  },
  WELFARE_NOT_VERIFIED: {
    status: 403,
    message: '우리카드 계정 인증을 먼저 마쳐 주세요.',
  },
  WELFARE_BALANCE_PENDING: {
    status: 403,
    message: '복후비 관리자가 전월 잔액을 입력하면 쓸 수 있습니다.',
  },
  WELFARE_SLACK_TOKEN_INVALID: { status: 400, message: 'Slack 봇 토큰을 확인하지 못했습니다.' },
  WELFARE_VERIFY_IN_PROGRESS: {
    status: 409,
    message: '우리카드 계정 인증이 이미 진행 중입니다. 잠시 후 결과를 확인해 주세요.',
  },
  WELFARE_VERIFY_LIMITED: {
    status: 429,
    message:
      '인증에 여러 번 실패했습니다. 비밀번호를 계속 틀리면 우리카드 계정이 잠길 수 있으니 한 시간 뒤에 다시 시도해 주세요.',
  },
  WELFARE_REVERIFY_REQUIRED: {
    status: 403,
    message: '우리카드 로그인에 3번 실패했습니다. 계정에서 재인증해 주세요.',
  },
  WELFARE_BROWSER_NOT_FOUND: {
    status: 400,
    message: '이 PC에서 Chrome을 찾지 못했습니다.',
  },
  WELFARE_UPLOAD_REJECTED: { status: 400, message: '올린 수집 결과가 올바르지 않습니다.' },
  WELFARE_CAPTURE_NOT_FOUND: { status: 404, message: '그 달의 캡처가 없습니다.' },
  WELFARE_CAPTURE_SIGNED: { status: 409, message: '이미 서명한 캡처입니다.' },
  WELFARE_CAPTURE_SIGN_CLOSED: {
    status: 409,
    message: '서명 기한이 지났습니다. 복후비 관리자가 새로 요청하면 서명할 수 있습니다.',
  },
  WELFARE_LEDGER_NOT_READY: {
    status: 409,
    message: '아직 장부를 내려받을 수 없습니다. 그 달의 취합이 끝나고, 장부에 들어갈 팀원이 있어야 합니다.',
  },
  ASSET_NOT_FOUND: { status: 404, message: '자산을 찾을 수 없습니다.' },
  ASSET_SUBMIT_CLOSED: { status: 409, message: '지금은 서명할 것이 없습니다.' },
  ASSET_LIST_CHANGED: {
    status: 409,
    message: '자산 목록이 바뀌었습니다. 목록을 다시 확인한 뒤 서명해 주세요.',
  },
  ASSET_COLLECTION_ACTIVE: {
    status: 409,
    message: '진행 중인 취합이 있습니다. 모두 서명하거나 기한이 지난 뒤에 다시 보낼 수 있습니다.',
  },
  BOARD_POST_NOT_FOUND: { status: 404, message: '글을 찾을 수 없습니다.' },
  BOARD_COMMENT_NOT_FOUND: { status: 404, message: '댓글을 찾을 수 없습니다.' },
  SCHEDULE_NOT_FOUND: { status: 404, message: '일정을 찾을 수 없습니다.' },
  PARKING_NOT_VERIFIED: {
    status: 409,
    message: '주차 관리자가 아이파킹 계정을 인증해야 신청할 수 있습니다.',
  },
  PARKING_COUPON_UNKNOWN: {
    status: 409,
    message: '지금은 쓸 수 없는 할인권입니다. 현황을 다시 확인해 주세요.',
  },
  PARKING_REQUEST_NOT_FOUND: { status: 404, message: '신청을 찾을 수 없습니다.' },
  PARKING_REQUEST_CLOSED: { status: 409, message: '이미 처리된 신청입니다.' },
  PARKING_REQUEST_APPLYING: {
    status: 409,
    message: '주차 관리자가 할인권을 적용하고 있는 신청입니다.',
  },
  PARKING_REQUEST_LIMIT: {
    status: 409,
    message: '대기 중인 신청이 너무 많습니다. 처리된 뒤에 다시 신청해 주세요.',
  },
  WEEKLY_REPORT_NOT_FOUND: { status: 404, message: '주간보고서를 찾을 수 없습니다.' },
  WEEKLY_REPORT_CLOSED: {
    status: 409,
    message: '지금은 서명을 받고 있지 않습니다. 취합 상태를 확인해 주세요.',
  },
  WEEKLY_REPORT_CHANGED: {
    status: 409,
    message: '업무가 바뀌었습니다. 보고서를 다시 확인한 뒤 서명해 주세요.',
  },
  WEEKLY_REPORT_LOCKED: {
    status: 409,
    message: '마감된 주의 업무는 고칠 수 없습니다. 보고 관리자가 취합을 다시 열어야 합니다.',
  },
  ASSET_LEDGER_NOT_READY: {
    status: 409,
    message: '아직 관리대장을 내려받을 수 없습니다. 취합을 요청하고, 모두 서명하거나 기한이 지나야 합니다.',
  },
  WEEKLY_REPORT_LEDGER_NOT_READY: {
    status: 409,
    message: '아직 엑셀을 내려받을 수 없습니다. 취합이 끝났는지, 적은 업무와 정리가 있는지 확인해 주세요.',
  },
  COLLECTION_ACTIVE: {
    status: 409,
    message: '진행 중인 취합이 있습니다. 화면을 새로 확인한 뒤 다시 요청해 주세요.',
  },
  COLLECTION_NOT_FOUND: { status: 404, message: '취합을 찾을 수 없습니다.' },
  COLLECTION_CLOSED: { status: 409, message: '이미 끝났거나 회수된 취합입니다. 화면을 새로 확인해 주세요.' },
  COLLECTION_LEDGER_MISSING: { status: 404, message: '그때의 엑셀이 남아 있지 않습니다.' },
  INTERNAL: { status: 500, message: '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' },
};

/** 클라이언트에 그대로 내려가도 되는, 의도된 실패 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message?: string, status?: number) {
    super(message ?? ERROR_SPECS[code].message);
    this.name = 'AppError';
    this.code = code;
    this.status = status ?? ERROR_SPECS[code].status;
  }
}
