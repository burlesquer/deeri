import type { ClientErrorCode } from './result';
import type { PanelLocation, PanelRoute } from './routes';

/**
 * 운영 화면을 누가 열 수 있는지. (순수 규칙)
 * 운영자(UserDto.operator)만 연다. 아니면 내 정보로 돌려보낸다. 메인 프로세스(패널을 여는 곳)와 패널의 관문이 이 규칙 하나를 쓴다.
 * 화면을 막는 것은 편의일 뿐이다: 서버가 요청마다 운영자인지 다시 확인한다.
 */
export const OPERATOR_ROUTE = 'operator' satisfies PanelRoute;
export const OPERATOR_ONLY_NOTICE = '운영자만 열 수 있는 화면입니다.';

const FALLBACK: PanelLocation = { route: 'profile', notice: OPERATOR_ONLY_NOTICE };

export const isOperatorRoute = (route: PanelRoute): boolean => route === OPERATOR_ROUTE;

/** 요청한 화면을 실제로 열 화면으로 바꾼다. */
export function resolveOperatorRoute(route: PanelRoute, isOperator: boolean): PanelLocation {
  return isOperatorRoute(route) && !isOperator ? FALLBACK : { route, notice: null };
}

/** 서버가 운영자가 아니라고(FORBIDDEN) 돌려줬을 때 가야 할 화면. 그 밖의 오류는 null: 화면에 그대로 보여 준다. */
export function operatorErrorFallback(code: ClientErrorCode): PanelLocation | null {
  return code === 'FORBIDDEN' ? FALLBACK : null;
}
