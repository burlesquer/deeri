import { useCallback, useEffect, useRef, useState } from 'react';
import { isAsanaRoute } from '../../common/asana-access';
import { isMailplugRoute } from '../../common/mailplug-access';
import { isOperatorRoute } from '../../common/operator-access';
import { isParkingRoute } from '../../common/parking-access';
import {
  isAssetRoute,
  isFeatureRoute,
  isPublicRoute,
  isWelfareRoute,
  type PanelLocation,
  type PanelRoute,
} from '../../common/routes';
import { isWeeklyReportRoute } from '../../common/weekly-report-access';
import { useSession } from '../shared/hooks/useSession';
import { PixelIcon } from '../shared/sprite/PixelIcon';
import { AsanaAccountScreen } from './features/asana/AsanaAccountScreen';
import { RoomsScreen } from './features/asana/RoomsScreen';
import { LeaveScreen } from './features/mailplug/LeaveScreen';
import { MailplugAccountScreen } from './features/mailplug/MailplugAccountScreen';
import { AssetsGate } from './features/assets/AssetsGate';
import { AssetsScreen } from './features/assets/AssetsScreen';
import { LoginScreen } from './features/auth/LoginScreen';
import { ResetScreen } from './features/auth/ResetScreen';
import { SignupScreen } from './features/auth/SignupScreen';
import { ParkingAccountScreen } from './features/parking/ParkingAccountScreen';
import { ParkingApplyScreen } from './features/parking/ParkingApplyScreen';
import { ParkingManageScreen } from './features/parking/ParkingManageScreen';
import { OperatorScreen } from './features/operator/OperatorScreen';
import { ProfileScreen } from './features/profile/ProfileScreen';
import { findFeature } from './features/registry';
import { TeamScreen } from './features/team/TeamScreen';
import { BoardScreen } from './features/team-space/BoardScreen';
import { ScheduleScreen } from './features/team-space/ScheduleScreen';
import { TeamSpaceGate } from './features/team-space/TeamSpaceGate';
import { isTeamSpaceRoute } from '../../common/routes';
import { WeeklyReportScreen } from './features/weekly-report/WeeklyReportScreen';
import { AccountScreen } from './features/welfare/AccountScreen';
import { AdminScreen } from './features/welfare/AdminScreen';
import { AlarmsScreen } from './features/welfare/AlarmsScreen';
import { DownloadScreen } from './features/welfare/DownloadScreen';
import { UpdateScreen } from './features/update/UpdateScreen';
import { UsageScreen } from './features/welfare/UsageScreen';
import { WelfareGate } from './features/welfare/WelfareGate';
import { useEscapeToClose } from './useEscapeToClose';
import { usePanelAutoHeight } from './usePanelAutoHeight';
import { PanelTitleContext } from './panel-title';
import { ROUTE_TITLES, type Navigate, type ScreenProps } from './router';

function WelfareScreen({ route, ...props }: ScreenProps & { route: PanelRoute }) {
  switch (route) {
    case 'welfare-usage':
      return <UsageScreen {...props} />;
    case 'welfare-alarms':
      return <AlarmsScreen />;
    case 'welfare-account':
      return <AccountScreen {...props} />;
    case 'welfare-download':
      return <DownloadScreen {...props} />;
    case 'welfare-admin':
      return <AdminScreen {...props} />;
    default:
      return null;
  }
}

function Screen({ route, ...props }: ScreenProps & { route: PanelRoute }) {
  if (isWelfareRoute(route)) {
    if (!props.user) return null;
    // 복후비 화면은 관문을 거친다: 팀·인증·전월 잔액·관리자 여부에 따라 다른 화면으로 돌려보낸다.
    return (
      <WelfareGate route={route} user={props.user} navigate={props.navigate}>
        <WelfareScreen route={route} {...props} />
      </WelfareGate>
    );
  }
  if (isAssetRoute(route)) {
    if (!props.user) return null;
    // 자산 화면도 관문을 거친다: 팀이 없으면 팀 관리로, 자산 관리자 전용 화면은 자산 관리자가 아니면 현황으로 돌려보낸다.
    return (
      <AssetsGate route={route} user={props.user} navigate={props.navigate}>
        <AssetsScreen route={route} {...props} />
      </AssetsGate>
    );
  }
  if (isTeamSpaceRoute(route)) {
    if (!props.user) return null;
    // 팀 게시판·일정도 관문을 거친다: 팀이 없으면 팀원 화면으로 돌려보낸다.
    return (
      <TeamSpaceGate route={route} user={props.user} navigate={props.navigate}>
        {route === 'team-board' ? <BoardScreen /> : <ScheduleScreen />}
      </TeamSpaceGate>
    );
  }
  if (isAsanaRoute(route)) {
    if (!props.user) return null;
    return route === 'asana-account' ? <AsanaAccountScreen {...props} /> : <RoomsScreen {...props} />;
  }
  if (isMailplugRoute(route)) {
    if (!props.user) return null;
    return route === 'mailplug-account' ? <MailplugAccountScreen {...props} /> : <LeaveScreen {...props} />;
  }
  if (isParkingRoute(route)) {
    if (!props.user) return null;
    // 누가 어느 화면을 열 수 있는지는 메인 프로세스가 먼저 거르고, 그사이 달라졌으면 화면의 요청이 알맞은 곳으로 돌려보낸다.
    if (route === 'parking-account') return <ParkingAccountScreen {...props} />;
    return route === 'parking-manage' ? <ParkingManageScreen {...props} /> : <ParkingApplyScreen {...props} />;
  }
  if (isWeeklyReportRoute(route)) {
    // 주간보고서도 관문을 거친다: 팀이 없으면 팀원 화면으로, 관리자 전용 화면은 관리자가 아니면 작성으로 돌려보낸다.
    return props.user ? <WeeklyReportScreen route={route} user={props.user} navigate={props.navigate} /> : null;
  }
  if (isOperatorRoute(route)) {
    // 운영 화면은 운영자에게만 열린다. 화면 안의 요청이 거절돼도 내 정보로 돌려보낸다.
    return props.user ? <OperatorScreen user={props.user} navigate={props.navigate} /> : null;
  }
  if (isFeatureRoute(route)) {
    const feature = findFeature(route);
    if (!feature) return null;
    const Component = feature.component;
    return <Component title={feature.label} description={feature.description} />;
  }
  switch (route) {
    case 'update':
      return <UpdateScreen />;
    case 'login':
      return <LoginScreen {...props} />;
    case 'signup':
      return <SignupScreen {...props} />;
    case 'reset':
      return <ResetScreen {...props} />;
    case 'profile':
      return <ProfileScreen {...props} />;
    case 'team':
      return <TeamScreen {...props} />;
    default:
      return null;
  }
}

/** 패널 창 하나가 모든 화면을 담는다. 경로는 메모리에만 있다. */
export function PanelApp() {
  const { user, loaded } = useSession();
  const [location, setLocation] = useState<PanelLocation | null>(null);
  /** 화면이 잠깐 바꿔 둔 제목(취합 목록). 없으면 화면 이름 */
  const [viewTitle, setViewTitle] = useState<string | null>(null);
  const bodyRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  usePanelAutoHeight(bodyRef, contentRef);
  useEscapeToClose();

  const navigate = useCallback<Navigate>(
    (route, notice) => setLocation({ route, notice: notice ?? null }),
    [],
  );

  useEffect(() => {
    let active = true;
    // 같은 화면을 다시 열면 입력하던 내용을 그대로 둔다. 돌려보낸 이유(안내)가 딸려 오면 그것만 바꾼다.
    const follow = (next: PanelLocation): void =>
      setLocation((current) => (current?.route === next.route && !next.notice ? current : next));
    const unsubscribe = window.deeri.panel.onNavigate(follow);
    window.deeri.panel.getRoute().then(
      (next) => active && follow(next),
      () => active && follow({ route: 'login', notice: null }),
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // 로그인/로그아웃으로 계정이 바뀌면 이전 화면이 남긴 안내를 지운다.
  const accountKey = user?.id ?? 'anonymous';
  useEffect(() => {
    setLocation((current) => (current?.notice ? { ...current, notice: null } : current));
  }, [accountKey]);

  // 로그인이 필요한 화면인데 세션이 없으면(만료 포함) 로그인 화면을 보여 준다.
  const route: PanelRoute | null =
    location && loaded ? (isPublicRoute(location.route) || user ? location.route : 'login') : null;

  return (
    <div className="panel-frame">
      <header className="panel-title">
        <h1 className="panel-title-text">{viewTitle ?? (route ? ROUTE_TITLES[route] : 'Deeri')}</h1>
        <button
          type="button"
          className="panel-close"
          aria-label="닫기"
          onClick={() => window.deeri.panel.close()}
        >
          <PixelIcon name="close" />
        </button>
      </header>
      <main className="panel-body" ref={bodyRef} data-route={route ?? undefined}>
        {/* 이 상자의 높이가 곧 화면 내용의 높이다. 창 높이를 여기에 맞춘다. */}
        <div ref={contentRef}>
          {route && (
            <PanelTitleContext.Provider value={setViewTitle}>
              <Screen
                // 계정이 바뀌면 화면을 새로 만들어, 입력했던 아이디와 비밀번호가 다음 사람에게 남지 않게 한다.
                key={`${route}:${accountKey}`}
                route={route}
                navigate={navigate}
                user={user}
                notice={route === location?.route ? (location?.notice ?? null) : null}
              />
            </PanelTitleContext.Provider>
          )}
        </div>
      </main>
    </div>
  );
}
