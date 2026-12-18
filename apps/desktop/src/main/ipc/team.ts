import {
  adminTransferSchema,
  assetManagerAssignSchema,
  parkingManagerAssignSchema,
  characterUpdateSchema,
  joinDecisionSchema,
  teamCreateSchema,
  teamJoinSchema,
  teamLeaveSchema,
  teamSearchQuerySchema,
  teamUpdateSchema,
  weeklyReportManagerAssignSchema,
  welfareManagerAssignSchema,
  type UserDto,
} from '@deeri/shared';
import { IPC } from '../../common/ipc';
import { noPayloadSchema } from '../../common/payloads';
import { ok, type ClientErrorCode, type Result } from '../../common/result';
import { joinRequestCount } from '../../common/team-rules';
import { withTeam } from '../session/team-membership';
import { refreshMe as refreshMeWith, type IpcContext } from './context';
import type { IpcRouter } from './router';

/** 화면이 알고 있는 내 상태(팀 소속, 대기 요청)가 서버와 어긋났다는 뜻의 오류. 이때는 /me를 다시 받는다. */
const STALE_STATE_CODES: readonly ClientErrorCode[] = ['ALREADY_IN_TEAM', 'JOIN_REQUEST_NOT_FOUND', 'NOT_IN_TEAM'];

export function registerTeamIpc(router: IpcRouter, ctx: IpcContext): void {
  const { endpoints, session } = ctx;

  const refreshMe = (): Promise<Result<UserDto>> => refreshMeWith(ctx);

  /** 바뀐 내 정보를 돌려주는 요청: 성공하면 그대로 세션에 반영하고, 상태가 어긋났다는 오류면 /me로 맞춘다. */
  const applyUser = async (call: () => Promise<Result<UserDto>>): Promise<Result<UserDto>> => {
    const result = await session.guard(call);
    if (result.ok) session.setUser(result.data);
    else if (STALE_STATE_CODES.includes(result.error.code)) await refreshMe();
    return result;
  };

  router.handle(IPC.meRefresh, noPayloadSchema, refreshMe);

  router.handle(IPC.meCharacterUpdate, characterUpdateSchema, (input) =>
    applyUser(() => endpoints.updateCharacter(input)),
  );

  router.handle(IPC.teamSearch, teamSearchQuerySchema, (input) =>
    session.guard(() => endpoints.searchTeams(input)),
  );

  // 가입 요청: 승인 전까지는 팀이 없고 pendingJoin만 채워진다.
  router.handle(IPC.teamJoin, teamJoinSchema, (input) => applyUser(() => endpoints.joinTeam(input)));
  router.handle(IPC.teamJoinCancel, noPayloadSchema, () => applyUser(() => endpoints.cancelJoin()));

  router.handle(IPC.teamCreate, teamCreateSchema, async (input) => {
    const result = await session.guard(() => endpoints.createTeam(input));
    if (!result.ok) {
      if (STALE_STATE_CODES.includes(result.error.code)) await refreshMe();
      return result;
    }
    // /me에 닿지 못하면 방금 받은 팀 목록에서 내 소속을 만들어 쓴다.
    const me = await refreshMe();
    const current = session.getUser();
    if (!me.ok && current) session.setUser(withTeam(current, result.data));
    return result;
  });

  // 부서명·팀명 고치기: 내 정보에도 팀 이름이 들어 있으므로(화면 제목, 장부 파일 이름) 함께 새로 맞춘다.
  router.handle(IPC.teamUpdate, teamUpdateSchema, async (input) => {
    const result = await session.guard(() => endpoints.updateTeam(input));
    if (!result.ok) {
      // 그사이 관리자가 아니게 됐거나 팀에서 빠졌다.
      if (STALE_STATE_CODES.includes(result.error.code) || result.error.code === 'FORBIDDEN') await refreshMe();
      return result;
    }
    const me = await refreshMe();
    const current = session.getUser();
    if (!me.ok && current) session.setUser(withTeam(current, result.data));
    return result;
  });

  router.handle(IPC.teamMine, noPayloadSchema, () => session.guard(() => endpoints.myTeam()));

  router.handle(IPC.teamRequestApprove, joinDecisionSchema, (input) =>
    session.guard(() => endpoints.approveJoinRequest(input)),
  );
  router.handle(IPC.teamRequestReject, joinDecisionSchema, (input) =>
    session.guard(() => endpoints.rejectJoinRequest(input)),
  );

  // 펫 메뉴의 배지용. 관리자가 아니면 서버에 묻지 않는다.
  router.handle(IPC.teamRequestCount, noPayloadSchema, async () => {
    const user = session.getUser();
    if (user?.team?.role !== 'admin') return ok(0);
    const team = await session.guard(() => endpoints.myTeam());
    return team.ok ? ok(joinRequestCount(team.data, user.id)) : team;
  });

  router.handle(IPC.teamTransfer, adminTransferSchema, async (input) => {
    const result = await session.guard(() => endpoints.transferAdmin(input));
    // 내 역할이 바뀌었으므로 사용자 정보를 다시 받는다.
    if (result.ok) await refreshMe();
    return result;
  });

  // 복후비 관리자 지정: 내가 맡거나 내려놓았을 수 있으므로 내 정보(완장)와 복후비 메뉴를 함께 새로 맞춘다.
  router.handle(IPC.teamWelfareManager, welfareManagerAssignSchema, async (input) => {
    const result = await session.guard(() => endpoints.assignWelfareManager(input));
    if (result.ok || STALE_STATE_CODES.includes(result.error.code) || result.error.code === 'FORBIDDEN') {
      await refreshMe();
      ctx.welfare.changed();
    }
    return result;
  });

  // 자산 관리자 지정: 내가 맡거나 내려놓았을 수 있으므로 내 정보를 새로 받아, 펫의 파란 완장과 팀 자산 메뉴가 바로 바뀐다.
  router.handle(IPC.teamAssetManager, assetManagerAssignSchema, async (input) => {
    const result = await session.guard(() => endpoints.assignAssetManager(input));
    if (result.ok || STALE_STATE_CODES.includes(result.error.code) || result.error.code === 'FORBIDDEN') await refreshMe();
    return result;
  });

  // 주차 관리자 지정: 서버가 팀의 주차 계정 상태를 지우므로 내 정보(보라 완장)와 주차 메뉴를 함께 새로 맞춘다.
  router.handle(IPC.teamParkingManager, parkingManagerAssignSchema, async (input) => {
    const result = await session.guard(() => endpoints.assignParkingManager(input));
    if (result.ok || STALE_STATE_CODES.includes(result.error.code) || result.error.code === 'FORBIDDEN') {
      await refreshMe();
      ctx.parking.changed();
    }
    return result;
  });

  // 주간보고서 관리자 지정: 내가 맡거나 내려놓았을 수 있으므로 내 정보를 새로 받아, 펫의 빨간 완장이 바로 바뀐다.
  router.handle(IPC.teamWeeklyReportManager, weeklyReportManagerAssignSchema, async (input) => {
    const result = await session.guard(() => endpoints.assignWeeklyReportManager(input));
    if (result.ok || STALE_STATE_CODES.includes(result.error.code) || result.error.code === 'FORBIDDEN') await refreshMe();
    return result;
  });

  // 나가면 팀이 없는 내 정보가 돌아온다: 펫의 완장이 사라지고 화면은 팀 없는 상태로 돌아간다.
  router.handle(IPC.teamLeave, teamLeaveSchema, (input) => applyUser(() => endpoints.leaveTeam(input)));
}
