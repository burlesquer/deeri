import type {
  AssetListDto,
  AssetMemberDetailDto,
  AssetOverviewDto,
  AssetSignatureDto,
  AssetTeamDto,
  SessionResult,
} from '@deeri/shared';
import { ASSET_LIMITS } from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  signupAndJoin,
  type CallResult,
  type TestContext,
} from './testApp.js';
import { HOUR, MID_JUNE } from './welfare.js';

export const SUBMIT_WINDOW = ASSET_LIMITS.submitWindowHours * HOUR;
export const STROKES = { strokes: [[{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }]] };

export interface AssetTeam {
  ctx: TestContext;
  /** 팀 관리자이자 자산 관리자 (U0000AAAA, 닉네임 manager_1) */
  manager: SessionResult;
  /** 팀원 (U0000BBBB, 닉네임 member_1) */
  member: SessionResult;
  code: string;
  teamId: string;
}

/** 가입 과정에서 시계가 조금씩 가므로, 팀이 다 만들어진 뒤의 시각이 정확히 start가 되게 맞춘다. */
export async function createAssetTeam(start: number = MID_JUNE): Promise<AssetTeam> {
  const ctx = await createTestApp({ start: start - HOUR });
  const { admin: manager, code, team } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'manager_1', '픽셀팀');
  const member = await signupAndJoin(ctx, 'U0000BBBB', 'member_1', code, manager.token);
  ctx.sender.notifications.length = 0;
  ctx.clock.advance(start - ctx.clock.now());
  return { ctx, manager, member, code, teamId: team.id };
}

export const itemBody = (overrides: Record<string, unknown> = {}) => ({
  scope: 'mine',
  category: '노트북',
  assetCode: 'WNB1000271',
  purpose: '사무용',
  note: '',
  ...overrides,
});

/** 자산코드 재발급이 필요한 자산 */
export const reissueBody = (overrides: Record<string, unknown> = {}) =>
  itemBody({
    category: '모니터',
    assetCode: '',
    reissue: true,
    request: '스티커 훼손',
    serial: 'SN-001',
    ...overrides,
  });

export const addItem = (ctx: TestContext, token: string, overrides: Record<string, unknown> = {}) =>
  call<AssetListDto>(ctx, 'POST', '/assets/items', { token, body: itemBody(overrides) });

export const addReissue = (ctx: TestContext, token: string, overrides: Record<string, unknown> = {}) =>
  call<AssetListDto>(ctx, 'POST', '/assets/items', { token, body: reissueBody(overrides) });

export const mine = async (ctx: TestContext, token: string): Promise<AssetListDto> =>
  dataOf(await call<AssetListDto>(ctx, 'GET', '/assets/mine', { token }));

export const overview = async (ctx: TestContext, token: string): Promise<AssetOverviewDto> =>
  dataOf(await call<AssetOverviewDto>(ctx, 'GET', '/assets/overview', { token }));

export const teamView = async (ctx: TestContext, token: string): Promise<AssetTeamDto> =>
  dataOf(await call<AssetTeamDto>(ctx, 'GET', '/assets/admin/team', { token }));

export const memberDetail = (ctx: TestContext, token: string, userId: string) =>
  call<AssetMemberDetailDto>(ctx, 'GET', `/assets/admin/member?userId=${userId}`, { token });

export const mySignature = (ctx: TestContext, token: string) =>
  call<AssetSignatureDto>(ctx, 'GET', '/assets/signature', { token });

export const sendCollection = (ctx: TestContext, token: string): Promise<CallResult<AssetTeamDto>> =>
  call<AssetTeamDto>(ctx, 'POST', '/assets/admin/collection', { token });

/** 지금의 내 목록을 그린 확인서에 서명한다. body를 주면 그대로 보낸다. */
export const confirm = async (ctx: TestContext, token: string, body?: unknown) => {
  const list = body === undefined ? await call<AssetListDto>(ctx, 'GET', '/assets/mine', { token }) : null;
  const assetIds = list?.body.success ? list.body.data.assets.map((asset) => asset.id) : [];
  return call<AssetOverviewDto>(ctx, 'POST', '/assets/confirm', { token, body: body ?? { ...STROKES, assetIds } });
};
