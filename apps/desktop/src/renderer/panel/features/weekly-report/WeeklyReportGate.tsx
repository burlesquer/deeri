import type { UserDto } from '@deeri/shared';
import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import type { ClientErrorCode } from '../../../../common/result';
import type { WeeklyReportRoute } from '../../../../common/routes';
import {
  resolveWeeklyReportRoute,
  weeklyReportAccess,
  weeklyReportErrorFallback,
} from '../../../../common/weekly-report-access';
import type { Navigate } from '../../router';
import { WeeklyReportContext, type WeeklyReportContextValue } from './weekly-context';

export interface WeeklyReportGateProps {
  /** 열려는 주간보고서 화면 */
  route: WeeklyReportRoute;
  user: UserDto;
  navigate: Navigate;
  children: ReactNode;
}

/**
 * 주간보고서 화면의 관문. 펫 메뉴·메인 프로세스와 같은 규칙(resolveWeeklyReportRoute)을 여기서도 지킨다:
 * 열어 둔 사이 팀을 나가면 팀원 화면으로, 관리자를 넘겨주면 작성으로 보낸다.
 */
export function WeeklyReportGate({ route, user, navigate, children }: WeeklyReportGateProps) {
  const target = resolveWeeklyReportRoute(route, weeklyReportAccess(user));
  const allowed = target.route === route;
  const { route: targetRoute, notice } = target;

  useEffect(() => {
    if (!allowed) navigate(targetRoute, notice ?? undefined);
  }, [allowed, targetRoute, notice, navigate]);

  const reportError = useCallback(
    (code: ClientErrorCode): boolean => {
      const fallback = weeklyReportErrorFallback(code, route);
      if (!fallback) return false;
      navigate(fallback.route, fallback.notice ?? undefined);
      return true;
    },
    [navigate, route],
  );
  const value = useMemo<WeeklyReportContextValue>(() => ({ reportError }), [reportError]);

  if (!allowed) return null;
  return <WeeklyReportContext.Provider value={value}>{children}</WeeklyReportContext.Provider>;
}
