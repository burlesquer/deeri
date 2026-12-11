import type {
  BoardPageDto,
  BoardPostDto,
  ScheduleEntryDto,
  ScheduleMonthDto,
  SessionResult,
  TeamSpaceOverviewDto,
} from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  signupAndJoin,
  signupPersonal,
  type CallResult,
  type TestContext,
} from './testApp.js';

/** 동작 사이에 시계를 이만큼 돌린다(같은 밀리초에 두 일이 겹치지 않게). */
export const STEP = 1000;

export interface SpaceTeam {
  ctx: TestContext;
  /** 팀 관리자 (닉네임 admin_1) */
  admin: SessionResult;
  /** 팀원 (닉네임 member_1) */
  member: SessionResult;
  /** 또 다른 팀원 (닉네임 member_2) */
  third: SessionResult;
  /** 다른 팀의 관리자 */
  outsider: SessionResult;
  /** 팀이 없는 사람 */
  loner: SessionResult;
  code: string;
  teamId: string;
}

export async function createSpaceTeam(): Promise<SpaceTeam> {
  const ctx = await createTestApp();
  const { admin, code, team } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'admin_1', '픽셀팀');
  const member = await signupAndJoin(ctx, 'U0000BBBB', 'member_1', code, admin.token);
  const third = await signupAndJoin(ctx, 'U0000CCCC', 'member_2', code, admin.token);
  const { admin: outsider } = await createTeamWithAdmin(ctx, 'U0000DDDD', 'outsider_1', '다른팀');
  const loner = await signupPersonal(ctx, 'U0000EEEE', 'loner_1');
  ctx.clock.advance(STEP);
  return { ctx, admin, member, third, outsider, loner, code, teamId: team.id };
}

export const tick = (team: SpaceTeam, steps = 1): void => team.ctx.clock.advance(STEP * steps);
export const nowIso = (team: SpaceTeam): string => new Date(team.ctx.clock.now()).toISOString();

export const postBody = (overrides: Record<string, unknown> = {}) => ({
  title: '회의 안내',
  body: '내일 10시 회의',
  notice: false,
  ...overrides,
});

/** 글을 쓰고 시계를 한 칸 돌린다. */
export async function writePost(
  team: SpaceTeam,
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<BoardPostDto> {
  const post = dataOf(await call<BoardPostDto>(team.ctx, 'POST', '/board/posts', { token, body: postBody(overrides) }));
  tick(team);
  return post;
}

/** 댓글을 달고 시계를 한 칸 돌린다. */
export async function comment(team: SpaceTeam, token: string, postId: string, body = '좋아요'): Promise<BoardPostDto> {
  const post = dataOf(
    await call<BoardPostDto>(team.ctx, 'POST', `/board/posts/${postId}/comments`, { token, body: { body } }),
  );
  tick(team);
  return post;
}

export const openPost = (team: SpaceTeam, token: string, postId: string): Promise<CallResult<BoardPostDto>> =>
  call<BoardPostDto>(team.ctx, 'GET', `/board/posts/${postId}`, { token });

export const listPosts = async (team: SpaceTeam, token: string, page = 1): Promise<BoardPageDto> =>
  dataOf(await call<BoardPageDto>(team.ctx, 'GET', `/board/posts?page=${page}`, { token }));

export const overview = async (team: SpaceTeam, token: string): Promise<TeamSpaceOverviewDto> =>
  dataOf(await call<TeamSpaceOverviewDto>(team.ctx, 'GET', '/team-space/overview', { token }));

export const entryBody = (overrides: Record<string, unknown> = {}) => ({
  title: '연차',
  startDate: '2026-02-10',
  endDate: null,
  allDay: true,
  startTime: null,
  endTime: null,
  ...overrides,
});

export const addEntry = (
  team: SpaceTeam,
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<CallResult<ScheduleEntryDto>> =>
  call<ScheduleEntryDto>(team.ctx, 'POST', '/schedule', { token, body: entryBody(overrides) });

/** 일정을 넣고 시계를 한 칸 돌린다. 실패하면 테스트를 깨뜨린다. */
export async function addEntryOk(
  team: SpaceTeam,
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<ScheduleEntryDto> {
  const entry = dataOf(await addEntry(team, token, overrides));
  tick(team);
  return entry;
}

export const month = async (team: SpaceTeam, token: string, value: string): Promise<ScheduleMonthDto> =>
  dataOf(await call<ScheduleMonthDto>(team.ctx, 'GET', `/schedule?month=${value}`, { token }));

export const countRows = (team: SpaceTeam, sql: string, ...params: string[]): number =>
  Number(team.ctx.db.prepare(sql).get(...params)?.['n']);
