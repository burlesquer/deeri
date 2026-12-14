import { AppError } from '../../lib/errors.js';

const OPERATOR_ONLY = '운영자만 쓸 수 있습니다.';

/**
 * 운영자 판정. 운영자는 앱 전체에 한 명이고 서버 설정(OPERATOR_LOGIN_ID)으로만 정한다.
 * DB에 두지 않으므로 지정·이전·해제하는 API가 있을 수 없다. 팀 역할과도 무관하다.
 */
export interface OperatorAccess {
  /** 운영자의 로그인 아이디(소문자). 운영자가 없으면 null */
  loginId: string | null;
  isOperator(user: { loginId: string }): boolean;
  /** 운영자가 아니면 FORBIDDEN */
  require(user: { loginId: string }): void;
}

export function createOperatorAccess(operatorLoginId: string | undefined): OperatorAccess {
  const loginId = operatorLoginId?.trim().toLowerCase() || null;
  const isOperator = (user: { loginId: string }): boolean => loginId !== null && user.loginId.toLowerCase() === loginId;
  return {
    loginId,
    isOperator,
    require(user) {
      if (!isOperator(user)) throw new AppError('FORBIDDEN', OPERATOR_ONLY);
    },
  };
}
