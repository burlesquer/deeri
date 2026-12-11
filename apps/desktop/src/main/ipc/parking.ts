import {
  parkingAdminQuerySchema,
  parkingMineQuerySchema,
  parkingRejectSchema,
  parkingRequestCreateSchema,
  parkingRequestRefSchema,
  type ParkingOverviewDto,
  type UserDto,
} from '@deeri/shared';
import { z } from 'zod';
import { IPC } from '../../common/ipc';
import { parkingApproveInputSchema, parkingCarsQuerySchema } from '../../common/parking';
import { NEEDS_PARKING_MANAGER_NOTICE, NEEDS_TEAM_FOR_PARKING_NOTICE } from '../../common/parking-access';
import { noPayloadSchema } from '../../common/payloads';
import { fail, ok, type ClientErrorCode, type Result } from '../../common/result';
import { refreshMe, type IpcContext } from './context';
import type { IpcRouter } from './router';

const SESSION_REQUIRED_MESSAGE = '로그인이 필요합니다.';
/** 화면이 알고 있는 내 소속이나 역할이 서버와 어긋났다는 뜻의 오류. 이때는 /me를 다시 받는다. */
const STALE_ROLE_CODES: readonly ClientErrorCode[] = ['NOT_IN_TEAM', 'FORBIDDEN'];
/** 화면이 알던 주차 상태(계정, 신청)가 서버와 어긋났다는 뜻의 오류. 이때는 요약을 다시 받게 한다. */
const STALE_STATE_CODES: readonly ClientErrorCode[] = [
  ...STALE_ROLE_CODES,
  'PARKING_NOT_VERIFIED',
  'PARKING_EXPIRED',
  'PARKING_COUPON_UNKNOWN',
  'PARKING_REQUEST_NOT_FOUND',
  'PARKING_REQUEST_CLOSED',
  'PARKING_REQUEST_APPLYING',
];

const statusQuerySchema = z.object({ force: z.boolean() });

/**
 * 주차 할인권. 신청과 승인 기록은 Deeri 서버에 있고, 아이파킹 로그인과 할인권 적용은 주차 관리자의 이 PC에서 한다.
 */
export function registerParkingIpc(router: IpcRouter, ctx: IpcContext): void {
  const { endpoints, session, parking } = ctx;
  const changed = (): void => parking.changed();

  /** 서버에 묻는다. 권한이나 상태가 어긋났다는 오류면 내 정보와 요약을 새로 맞춘다. */
  const call = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await session.guard(request);
    if (result.ok) return result;
    if (STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    if (STALE_STATE_CODES.includes(result.error.code)) changed();
    return result;
  };

  /** 성공하면 느낌표나 배지가 달라지는 요청 */
  const callAndNotify = async <T>(request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const result = await call(request);
    if (result.ok) changed();
    return result;
  };

  /** 주차 관리자의 것으로만 일한다: 이 PC의 아이파킹 로그인을 쓰는 일들 */
  const asManager = async <T>(run: (user: UserDto) => Promise<Result<T>>): Promise<Result<T>> => {
    const user = session.getUser();
    if (!user) return fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
    if (!user.team) return fail('NOT_IN_TEAM', NEEDS_TEAM_FOR_PARKING_NOTICE);
    if (!user.team.parkingManager) return fail('FORBIDDEN', NEEDS_PARKING_MANAGER_NOTICE);
    const result = await run(user);
    // 기다리는 사이 로그아웃했거나 계정이 바뀌었으면 결과를 다음 사람에게 넘기지 않는다.
    if (session.getUser()?.id !== user.id) return fail('UNAUTHORIZED', SESSION_REQUIRED_MESSAGE);
    if (!result.ok && STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
    return result;
  };

  /**
   * 서버의 계정 상태를 이 PC의 로그인과 맞춘다: 서버는 인증됐다는데 이 PC에 로그인이 없으면(PC를 바꿨거나 자료가 지워졌다)
   * 서버에도 그렇게 알려 팀의 주차 메뉴가 열린 채 남지 않게 한다. 주차 관리자가 아니면 이 PC에 남은 로그인을 지운다.
   */
  const reconcile = async (user: UserDto, overview: ParkingOverviewDto): Promise<ParkingOverviewDto> => {
    const local = await parking.service.localStatus(user.id);
    if (!overview.isManager) {
      if (local !== 'none') void parking.service.forget(user.id).catch(() => undefined);
      return overview;
    }
    if (overview.account !== 'verified' || local === 'verified') return overview;
    const fixed = await session.guard(() => (local === 'expired' ? endpoints.parkingExpireAccount() : endpoints.parkingClearAccount()));
    return fixed.ok ? { ...overview, account: fixed.data.account } : overview;
  };

  // 펫 메뉴의 느낌표·잠금·배지와 패널의 관문용. 팀이 없으면 서버에 묻지 않는다.
  router.handle(IPC.parkingOverview, noPayloadSchema, async () => {
    const user = session.getUser();
    if (user && !user.team) return fail('NOT_IN_TEAM', NEEDS_TEAM_FOR_PARKING_NOTICE);
    const result = await session.guard(() => endpoints.parkingOverview());
    if (!result.ok) {
      if (STALE_ROLE_CODES.includes(result.error.code)) await refreshMe(ctx);
      return result;
    }
    return user ? ok(await reconcile(user, result.data)) : result;
  });

  // 현황: 주차 관리자가 열면 아이파킹에서 새로 읽어 올린다. 아이파킹을 읽지 못했으면 올려 둔 것을 보여 준다.
  router.handle(IPC.parkingStatus, statusQuerySchema, async ({ force }) => {
    const user = session.getUser();
    if (!user?.team?.parkingManager) return call(() => endpoints.parkingStatus());
    const synced = await asManager((manager) => parking.service.syncStatus(manager.id, force));
    if (synced.ok || synced.error.code !== 'PARKING_FAILED') return synced;
    const kept = await call(() => endpoints.parkingStatus());
    // 새로 읽으라고 눌렀는데 못 읽었으면 이유를 보여 준다.
    return force || !kept.ok ? (kept.ok ? synced : kept) : kept;
  });

  router.handle(IPC.parkingAccount, noPayloadSchema, () => asManager(async (user) => ok(await parking.service.account(user.id))));
  router.handle(IPC.parkingLogin, noPayloadSchema, () => asManager((user) => parking.service.login(user.id)));
  router.handle(IPC.parkingLoginCancel, noPayloadSchema, () =>
    asManager(async (user) => ok(await parking.service.cancelLogin(user.id))),
  );
  router.handle(IPC.parkingLoginFinish, noPayloadSchema, () =>
    asManager(async (user) => ok(await parking.service.finishLogin(user.id))),
  );

  router.handle(IPC.parkingRequestCreate, parkingRequestCreateSchema, (input) =>
    callAndNotify(() => endpoints.parkingCreateRequest(input)),
  );
  router.handle(IPC.parkingRequestsMine, parkingMineQuerySchema, async (input) => {
    const result = await call(() => endpoints.parkingMyRequests(input));
    // 처리 결과를 방금 봤다: 신청 메뉴의 느낌표가 사라진다. (볼 것이 없었으면 알리지 않는다: 화면이 끝없이 다시 받지 않게)
    if (result.ok && result.data.items.some((item) => !item.seen)) changed();
    return result;
  });
  router.handle(IPC.parkingRequestCancel, parkingRequestRefSchema, (input) =>
    callAndNotify(() => endpoints.parkingCancelRequest(input)),
  );

  router.handle(IPC.parkingRequestsAdmin, parkingAdminQuerySchema, (input) => call(() => endpoints.parkingRequests(input)));
  router.handle(IPC.parkingCars, parkingCarsQuerySchema, ({ tail }) => asManager((user) => parking.service.cars(user.id, tail)));
  router.handle(IPC.parkingApprove, parkingApproveInputSchema, (input) =>
    asManager((user) => parking.service.approve(user.id, input)),
  );
  router.handle(IPC.parkingReject, parkingRejectSchema, (input) => callAndNotify(() => endpoints.parkingReject(input)));
  // '적용 중'으로 남은 신청을 사람이 마무리한다: 아이파킹은 건드리지 않는다.
  router.handle(IPC.parkingRecordApplied, parkingApproveInputSchema, ({ id, carNumber }) =>
    callAndNotify(() => endpoints.parkingApprove({ id, appliedCarNumber: carNumber })),
  );
  router.handle(IPC.parkingRevoke, parkingRequestRefSchema, ({ id }) => asManager((user) => parking.service.revoke(user.id, id)));
  router.handle(IPC.parkingRecordRevoked, parkingRequestRefSchema, (input) => callAndNotify(() => endpoints.parkingRevoke(input)));
  router.handle(IPC.parkingReleaseRevoking, parkingRequestRefSchema, (input) =>
    callAndNotify(() => endpoints.parkingRevokeRelease(input)),
  );
  router.handle(IPC.parkingReleaseApplying, parkingRequestRefSchema, (input) =>
    callAndNotify(() => endpoints.parkingRelease(input)),
  );
}
