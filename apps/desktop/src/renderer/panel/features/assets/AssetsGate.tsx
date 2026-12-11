import type { AssetOverviewDto, UserDto } from '@deeri/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { assetAccess, assetErrorFallback, resolveAssetRoute } from '../../../../common/assets-access';
import type { ClientErrorCode } from '../../../../common/result';
import type { AssetRoute } from '../../../../common/routes';
import { usePanelShown } from '../../../shared/hooks/usePanelShown';
import { useVisibleInterval } from '../../../shared/hooks/usePanelVisibility';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import type { Navigate } from '../../router';
import { AssetsContext, type AssetsContextValue } from './assets-context';
import { OVERVIEW_REFRESH_MS } from './status-card';

export interface AssetsGateProps {
  /** 열려는 자산 화면 */
  route: AssetRoute;
  user: UserDto;
  navigate: Navigate;
  children: ReactNode;
}

/**
 * 자산 화면의 관문. 펫 메뉴·메인 프로세스와 같은 규칙(resolveAssetRoute)을 여기서도 지킨다:
 * 팀이 없으면 팀 관리로, 자산 관리자 전용 화면인데 자산 관리자가 아니면(그사이 역할이 바뀌었다) 현황으로 보낸다.
 * 요약을 받기 전에는 아무 화면도 그리지 않는다.
 */
export function AssetsGate({ route, user, navigate, children }: AssetsGateProps) {
  const [overview, setOverview] = useState<AssetOverviewDto | null>(null);
  const { run, busy, error } = useRequest();
  // 자산 관리자를 맡거나 내려놓으면 요약도 달라진다.
  const role = user.team?.assetManager ?? false;

  // 여러 번 겹쳐 물을 수 있다(패널 열림, assets:changed): 늦게 도착한 이전 응답이 새 응답을 덮지 못하게 한다.
  const latestLoad = useRef(0);
  const load = useCallback(async (): Promise<void> => {
    latestLoad.current += 1;
    const asked = latestLoad.current;
    const loaded = await run(() => window.deeri.assets.overview());
    if (loaded && latestLoad.current === asked) setOverview(loaded);
  }, [run]);

  useEffect(() => {
    void load();
  }, [load, role]);
  usePanelShown(() => void load());
  // 다른 창이나 이 창의 화면이 상태를 바꾸면(서명, 자산 수정, 취합 알림) 다시 받는다.
  useEffect(() => window.deeri.assets.onChanged(() => void load()), [load]);

  // 팀이 없으면 요약을 받을 수 없다(NOT_IN_TEAM): 요약 없이도 팀 관리로 보낸다.
  const isManager = assetAccess(user).isManager;
  const target = resolveAssetRoute(route, { inTeam: user.team !== null, isManager });
  const redirect = target.route === route ? null : target;
  const redirectRoute = redirect?.route;
  const redirectNotice = redirect?.notice;

  useEffect(() => {
    if (redirectRoute) navigate(redirectRoute, redirectNotice ?? undefined);
  }, [redirectRoute, redirectNotice, navigate]);

  const reportError = useCallback(
    (code: ClientErrorCode): boolean => {
      const fallback = assetErrorFallback(code, route);
      if (!fallback) return false;
      navigate(fallback.route, fallback.notice ?? undefined);
      return true;
    },
    [navigate, route],
  );

  const changed = useCallback((): void => window.deeri.assets.notifyChanged(), []);
  // 취합이 진행 중인 동안에는 패널이 보이는 내내 가끔 다시 묻는다(펫 메뉴의 느낌표도 같이 맞춰진다):
  // 이 PC의 시계가 틀려도 기한이 지나면 카드가 서버를 따라 바뀐다. 패널을 숨기면 멈춘다.
  useVisibleInterval(changed, OVERVIEW_REFRESH_MS, overview?.collection?.active === true);

  const value = useMemo<AssetsContextValue | null>(
    () => (overview ? { overview, setOverview, reportError, changed } : null),
    [overview, reportError, changed],
  );

  if (redirect) return null;
  if (!value) {
    return (
      <div className="stack">
        {busy && <Notice>자산 상태를 확인하는 중입니다.</Notice>}
        <ErrorNotice error={error} />
        {error && <Button onClick={() => void load()}>다시 시도</Button>}
      </div>
    );
  }
  return (
    <AssetsContext.Provider value={value}>
      {/* 다시 받다가 실패하면 화면은 이전 상태로 남는다: 그 사실을 알린다. */}
      <ErrorNotice error={error} />
      {children}
    </AssetsContext.Provider>
  );
}
