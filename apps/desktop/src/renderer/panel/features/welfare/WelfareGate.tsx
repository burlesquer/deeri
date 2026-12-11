import type { UserDto, WelfareOverviewDto } from '@deeri/shared';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ClientErrorCode } from '../../../../common/result';
import type { WelfareRoute } from '../../../../common/routes';
import { resolveWelfareRoute, welfareAccess, welfareErrorFallback } from '../../../../common/welfare-access';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import type { Navigate } from '../../router';
import { WelfareContext, type WelfareContextValue } from './welfare-context';
import './welfare.css';

export interface WelfareGateProps {
  route: WelfareRoute;
  user: UserDto;
  navigate: Navigate;
  children: ReactNode;
}

/**
 * 복리후생비 화면의 관문. 펫 메뉴·메인 프로세스와 같은 규칙(resolveWelfareRoute)을 여기서도 지킨다:
 * 팀이 없으면 팀 관리로, 인증 전이면 계정으로, 전월 잔액이 없으면 계정(관리자는 관리자 설정)으로,
 * 관리자 전용 화면인데 관리자가 아니면 사용내역으로 보낸다. 요약을 받기 전에는 아무 화면도 그리지 않는다.
 */
export function WelfareGate({ route, user, navigate, children }: WelfareGateProps) {
  const [overview, setOverview] = useState<WelfareOverviewDto | null>(null);
  const { run, busy, error } = useRequest();

  const load = useCallback(async (): Promise<void> => {
    const loaded = await run(() => window.deeri.welfare.overview());
    if (loaded) setOverview(loaded);
  }, [run]);

  useEffect(() => {
    void load();
  }, [load]);
  usePanelShown(() => void load());
  // 다른 창이나 이 창의 화면이 상태를 바꾸면(인증, 서명, 전월 잔액 기입 등) 잠금을 다시 계산한다.
  useEffect(() => window.deeri.welfare.onChanged(() => void load()), [load]);

  // 팀이 없으면 요약을 받을 수 없다(NOT_IN_TEAM): 요약 없이도 팀 관리로 보낸다.
  const target = useMemo(
    () => (overview || !user.team ? resolveWelfareRoute(route, welfareAccess(user, overview)) : null),
    [route, user, overview],
  );
  const redirect = target && target.route !== route ? target : null;

  useEffect(() => {
    if (redirect) navigate(redirect.route, redirect.notice ?? undefined);
  }, [redirect, navigate]);

  const isManager = overview?.isManager ?? false;
  const reportError = useCallback(
    (code: ClientErrorCode): boolean => {
      const fallback = welfareErrorFallback(code, route, isManager);
      if (!fallback) return false;
      navigate(fallback.route, fallback.notice ?? undefined);
      return true;
    },
    [route, isManager, navigate],
  );

  const changed = useCallback((): void => window.deeri.welfare.notifyChanged(), []);

  const value = useMemo<WelfareContextValue | null>(
    () => (overview ? { overview, reportError, changed } : null),
    [overview, reportError, changed],
  );

  if (redirect) return null;
  if (!value) {
    return (
      <div className="stack">
        {busy && <Notice>복리후생비 상태를 확인하는 중입니다.</Notice>}
        <ErrorNotice error={error} />
        {error && <Button onClick={() => void load()}>다시 시도</Button>}
      </div>
    );
  }
  return <WelfareContext.Provider value={value}>{children}</WelfareContext.Provider>;
}
