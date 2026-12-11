import type {
  ParkingOverviewDto,
  ParkingRequestDto,
  ParkingRequestPage,
  ParkingStatusDto,
} from '@deeri/shared';
import { call, dataOf, type CallResult } from './testApp.js';
import { tick, type SpaceTeam } from './teamSpace.js';

/** 팀 구성은 팀 게시판 테스트와 같다: admin(팀 관리자이자 주차 관리자), member, third, 다른 팀의 outsider, 팀 없는 loner */
export type ParkingTeam = SpaceTeam;

export const COUPONS = [
  { key: 'c-1h', name: '1시간 무료', remaining: 12, usedToday: 3 },
  { key: 'c-day', name: '종일권', remaining: null, usedToday: null },
];

export const snapshot = (overrides: Record<string, unknown> = {}) => ({
  store: '픽셀타워 3층',
  parkingLot: '픽셀타워 주차장',
  coupons: COUPONS,
  ...overrides,
});

export const requestBody = (overrides: Record<string, unknown> = {}) => ({
  carNumber: '12가 3456',
  couponKey: 'c-1h',
  count: 1,
  department: 'ABC',
  userName: '박성준',
  company: '신도리코',
  reason: '미팅',
  ...overrides,
});

export const pushAccount = (team: ParkingTeam, token: string, body: unknown = snapshot()) =>
  call<ParkingStatusDto>(team.ctx, 'PUT', '/parking/account', { token, body });
export const expireAccount = (team: ParkingTeam, token: string) =>
  call<ParkingStatusDto>(team.ctx, 'POST', '/parking/account/expire', { token });
export const releaseAccount = (team: ParkingTeam, token: string) =>
  call<ParkingStatusDto>(team.ctx, 'DELETE', '/parking/account', { token });
export const status = async (team: ParkingTeam, token: string) =>
  dataOf(await call<ParkingStatusDto>(team.ctx, 'GET', '/parking/status', { token }));
export const overview = async (team: ParkingTeam, token: string) =>
  dataOf(await call<ParkingOverviewDto>(team.ctx, 'GET', '/parking/overview', { token }));

export const createRequest = (team: ParkingTeam, token: string, body: unknown = requestBody()) =>
  call<ParkingRequestDto>(team.ctx, 'POST', '/parking/requests', { token, body });

/** 신청을 내고 시계를 한 칸 돌린다. */
export async function request(
  team: ParkingTeam,
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<ParkingRequestDto> {
  const created = dataOf(await createRequest(team, token, requestBody(overrides)));
  tick(team);
  return created;
}

export const mine = (team: ParkingTeam, token: string, page?: number | string) =>
  call<ParkingRequestPage>(team.ctx, 'GET', `/parking/requests/mine${page === undefined ? '' : `?page=${page}`}`, {
    token,
  });
export const listRequests = (team: ParkingTeam, token: string, state: string, page?: number) =>
  call<ParkingRequestPage>(
    team.ctx,
    'GET',
    `/parking/requests?state=${state}${page === undefined ? '' : `&page=${page}`}`,
    { token },
  );
export const item = (team: ParkingTeam, token: string, id: string) =>
  call<ParkingRequestDto>(team.ctx, 'GET', `/parking/requests/item?id=${encodeURIComponent(id)}`, { token });
export const claim = (team: ParkingTeam, token: string, id: unknown) =>
  call<ParkingRequestDto>(team.ctx, 'POST', '/parking/requests/claim', { token, body: { id } });
export const release = (team: ParkingTeam, token: string, id: unknown) =>
  call<ParkingRequestDto>(team.ctx, 'POST', '/parking/requests/release', { token, body: { id } });
const revokeCall = (path: string) => (team: ParkingTeam, token: string, id: unknown) =>
  call<ParkingRequestDto>(team.ctx, 'POST', `/parking/requests/revoke${path}`, { token, body: { id } });
export const claimRevoke = revokeCall('/claim');
export const releaseRevoke = revokeCall('/release');
export const revoke = revokeCall('');

/** '취소 중'으로 잡고 적용을 취소한 뒤 시계를 한 칸 돌린다. */
export async function revokeOk(team: ParkingTeam, token: string, id: string): Promise<ParkingRequestDto> {
  dataOf(await claimRevoke(team, token, id));
  const revoked = dataOf(await revoke(team, token, id));
  tick(team);
  return revoked;
}

export const cancel = (team: ParkingTeam, token: string, id: unknown) =>
  call<{ ok: true }>(team.ctx, 'POST', '/parking/requests/cancel', { token, body: { id } });
export const approve = (team: ParkingTeam, token: string, id: string, appliedCarNumber: unknown = '12가3456') =>
  call<ParkingRequestDto>(team.ctx, 'POST', '/parking/requests/approve', { token, body: { id, appliedCarNumber } });
export const reject = (team: ParkingTeam, token: string, id: string, reason: unknown = '할인권이 모자랍니다') =>
  call<ParkingRequestDto>(team.ctx, 'POST', '/parking/requests/reject', { token, body: { id, reason } });

/** '적용 중'으로 잡고 승인한 뒤 시계를 한 칸 돌린다. */
export async function approveOk(team: ParkingTeam, token: string, id: string): Promise<ParkingRequestDto> {
  dataOf(await claim(team, token, id));
  const decided = dataOf(await approve(team, token, id));
  tick(team);
  return decided;
}

export const assignManager = (team: ParkingTeam, userId: string): Promise<CallResult<unknown>> =>
  call(team.ctx, 'POST', '/teams/mine/parking-manager', { token: team.admin.token, body: { userId } });
