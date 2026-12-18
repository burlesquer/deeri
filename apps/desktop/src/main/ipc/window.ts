import { clipboard } from 'electron';
import { IPC } from '../../common/ipc';
import {
  clipboardTextSchema,
  interactiveSchema,
  noPayloadSchema,
  panelHeightSchema,
  panelViewerSchema,
  petMenuChipsSchema,
  petMenuLevelSchema,
  petSeqSchema,
} from '../../common/payloads';
import { petTellSchema } from '../../common/pet-bubble';
import { ok } from '../../common/result';
import { isAssetRoute, isPublicRoute, isWelfareRoute, panelRouteSchema, type PanelRoute } from '../../common/routes';
import { assetAccess, resolveAssetRoute } from '../../common/assets-access';
import { isTeamSpaceRoute } from '../../common/routes';
import { resolveTeamSpaceRoute } from '../../common/team-space-access';
import { isOperatorRoute, resolveOperatorRoute } from '../../common/operator-access';
import { isAsanaRoute, resolveAsanaRoute } from '../../common/asana-access';
import { isMailplugRoute, resolveMailplugRoute } from '../../common/mailplug-access';
import { isParkingRoute, parkingAccess, resolveParkingRoute } from '../../common/parking-access';
import { isWeeklyReportRoute, resolveWeeklyReportRoute, weeklyReportAccess } from '../../common/weekly-report-access';
import { resolveWelfareRoute, welfareAccess } from '../../common/welfare-access';
import { logError } from '../log';
import type { IpcContext } from './context';
import type { IpcRouter } from './router';

export function registerWindowIpc(router: IpcRouter, ctx: IpcContext): void {
  const { pet, panel, session, welfare, asana, mailplug, endpoints } = ctx;

  /**
   * 요청한 화면을 연다. 화면을 직접 지정해 열 수 있으므로 메뉴의 잠금과 같은 규칙을 여기서도 지킨다:
   * 로그인이 필요한 화면을 로그아웃 상태에서 요청하면 로그인으로, 복후비 화면은 팀·인증·관리자 여부에 따라, 자산 화면은 팀이 없으면 팀 관리로, 자산 관리자 전용 화면은 자산 관리자가 아니면 현황으로 돌려보낸다.
   */
  const openPanel = async (route: PanelRoute): Promise<void> => {
    const user = session.getUser();
    if (!user) return panel.open(isPublicRoute(route) ? route : 'login');
    if (isAsanaRoute(route)) {
      const { status } = await asana.overview(user.id);
      if (session.getUser()?.id !== user.id) return panel.open(session.getUser() ? 'profile' : 'login');
      const target = resolveAsanaRoute(route, status);
      return panel.open(target.route, target.notice);
    }
    if (isMailplugRoute(route)) {
      const { status } = await mailplug.overview(user.id);
      if (session.getUser()?.id !== user.id) return panel.open(session.getUser() ? 'profile' : 'login');
      const target = resolveMailplugRoute(route, status);
      return panel.open(target.route, target.notice);
    }
    // 주차: 팀이 없으면 팀원 화면으로, 계정이 인증되지 않았으면 주차 관리자는 계정 화면으로 보낸다. 상태를 못 받았으면 잠긴 것으로 본다.
    if (isParkingRoute(route)) {
      const overview = user.team ? await session.guard(() => endpoints.parkingOverview()) : null;
      const current = session.getUser();
      if (current?.id !== user.id) return panel.open(current ? 'profile' : 'login');
      const target = resolveParkingRoute(route, parkingAccess(current, overview?.ok ? overview.data.account : null));
      return panel.open(target.route, target.notice);
    }
    if (isAssetRoute(route)) {
      const target = resolveAssetRoute(route, assetAccess(user));
      return panel.open(target.route, target.notice);
    }
    // 운영 화면: 운영자가 아니면 내 정보로 돌려보낸다. (서버도 요청마다 다시 확인한다.)
    if (isOperatorRoute(route)) {
      const target = resolveOperatorRoute(route, user.operator);
      return panel.open(target.route, target.notice);
    }
    // 팀 게시판·일정: 팀이 없으면 팀원 화면(팀을 만들거나 들어가는 곳)으로 보낸다.
    if (isTeamSpaceRoute(route)) {
      const target = resolveTeamSpaceRoute(route, user.team !== null);
      return panel.open(target.route, target.notice);
    }
    // 주간보고서: 팀이 없으면 팀원 화면으로, 관리자 전용 화면은 주간보고서 관리자가 아니면 작성으로 보낸다.
    if (isWeeklyReportRoute(route)) {
      const target = resolveWeeklyReportRoute(route, weeklyReportAccess(user));
      return panel.open(target.route, target.notice);
    }
    if (!isWelfareRoute(route)) return panel.open(route);
    const overview = await welfare.overviewFor(user);
    // 기다리는 사이 로그아웃했거나 계정이 바뀌었으면 처음부터 다시 판단한다.
    const current = session.getUser();
    if (current?.id !== user.id) return panel.open(current ? 'profile' : 'login');
    const target = resolveWelfareRoute(route, welfareAccess(current, overview));
    panel.open(target.route, target.notice);
  };

  router.on(IPC.petSetInteractive, interactiveSchema, (interactive) => pet.setInteractive(interactive));
  router.on(IPC.petDragStart, noPayloadSchema, () => pet.dragStart());
  router.on(IPC.petDragMove, noPayloadSchema, () => pet.dragMove());
  router.on(IPC.petDragEnd, noPayloadSchema, () => pet.dragEnd());

  router.on(IPC.petOpenPanel, panelRouteSchema, (route) => {
    openPanel(route).catch((error: unknown) => logError(IPC.petOpenPanel, error));
  });

  router.on(IPC.petHide, noPayloadSchema, () => pet.requestHide());
  router.on(IPC.petAnimationDone, petSeqSchema, (seq) => pet.animationDone(seq));
  router.query(IPC.petReady, () => pet.ready());
  router.query(IPC.petBubbleSide, () => pet.bubbleSide());
  router.query(IPC.petZoom, () => pet.zoom());
  router.query(IPC.petPin, () => pet.pins());
  router.on(IPC.petPinMenuLevel, petMenuLevelSchema, (level) => pet.rememberMenuLevel(level));
  router.query(IPC.petCut, () => pet.cut());
  router.handle(IPC.petMenuOpen, petMenuChipsSchema, (chips) => ok(pet.openMenu(chips)));
  router.on(IPC.petMenuClose, noPayloadSchema, () => pet.closeMenu());

  router.on(IPC.panelClose, noPayloadSchema, () => panel.hide());
  router.on(IPC.panelFitHeight, panelHeightSchema, (height) => panel.fitHeight(height));
  router.on(IPC.panelSetViewer, panelViewerSchema, (on) => panel.setViewer(on));
  router.on(IPC.petTell, petTellSchema, (text) => pet.tell(text));
  router.query(IPC.panelGetRoute, () => panel.getLocation());

  router.handle(IPC.clipboardCopy, clipboardTextSchema, (text) => {
    clipboard.writeText(text);
    return ok({ ok: true as const });
  });
}
