import ExcelJS from 'exceljs';
import type {
  SessionResult,
  WeeklyReportCompileDto,
  WeeklyReportLedgerDto,
  WeeklyReportMineDto,
  WeeklyReportOptionsDto,
  WeeklyReportTeamDto,
} from '@deeri/shared';
import {
  call,
  createTeamWithAdmin,
  createTestApp,
  dataOf,
  signupAndJoin,
  type CallResult,
  type TestContext,
} from './testApp.js';
import { HOUR, kst } from './welfare.js';

/** 이번 주 수요일 10:00 (KST). 이번 주는 2026-12-14(월) ~ 12-18(금), 기본 기한은 금요일 17:00 */
export const WEDNESDAY = kst(2026, 12, 16, 10, 0);
export const THIS_WEEK = '2026-12-14';
export const LAST_WEEK = '2026-12-07';
export const NEXT_WEEK = '2026-12-21';
export const DEADLINE = kst(2026, 12, 18, 17, 0);
export const STROKES = [[{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }]];

/** 시험용 팀이 만들어 둔 업무 구분. 새 팀에는 구분이 하나도 없다. */
export const SAMPLE_KINDS = ['개발', '운영', '연구', '공통'] as const;

export interface WeeklyTeam {
  ctx: TestContext;
  /** 팀 관리자이자 주간보고서 관리자 (U0000AAAA, 닉네임 manager_1) */
  manager: SessionResult;
  /** 팀원 (U0000BBBB, 닉네임 member_1) */
  member: SessionResult;
  code: string;
  teamId: string;
}

/** 시계를 그 시각으로 맞춘다. */
export const goTo = (ctx: TestContext, at: number): void => ctx.clock.advance(at - ctx.clock.now());

/** 팀은 지지난주에 업무 구분까지 만들어졌고, 다 만들어진 뒤의 시각이 정확히 start가 된다. */
export async function createWeeklyTeam(start: number = WEDNESDAY): Promise<WeeklyTeam> {
  const ctx = await createTestApp({ start: start - 14 * 24 * HOUR });
  const { admin: manager, code, team } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'manager_1', '픽셀팀');
  const member = await signupAndJoin(ctx, 'U0000BBBB', 'member_1', code, manager.token);
  dataOf(await putKinds(ctx, manager.token, SAMPLE_KINDS.map((name) => ({ id: null, name }))));
  ctx.sender.notifications.length = 0;
  goTo(ctx, start);
  return { ctx, manager, member, code, teamId: team.id };
}

export const entryBody = (overrides: Record<string, unknown> = {}) => ({
  projectId: null,
  projectName: '출입 관리',
  now: ' - 조회 화면 추가',
  next: ' - 현장 시험',
  status: 'doing',
  progress: 70,
  issue: '',
  ...overrides,
});


export const putEntry = (ctx: TestContext, token: string, id: string, overrides: Record<string, unknown> = {}) =>
  call<WeeklyReportMineDto>(ctx, 'PUT', `/weekly-report/entries/${id}`, { token, body: entryBody(overrides) });

const weekQuery = (week?: string): string => (week === undefined ? '' : `?week=${week}`);

export const addEntry = (ctx: TestContext, token: string, overrides: Record<string, unknown> = {}, week?: string) =>
  call<WeeklyReportMineDto>(ctx, 'POST', `/weekly-report/entries${weekQuery(week)}`, { token, body: entryBody(overrides) });

export const mine = async (ctx: TestContext, token: string, week?: string): Promise<WeeklyReportMineDto> =>
  dataOf(await call<WeeklyReportMineDto>(ctx, 'GET', `/weekly-report/mine${weekQuery(week)}`, { token }));

/** 지금의 내 업무에 서명한다. fingerprint를 주면 그대로 보낸다. */
export const sign = async (
  ctx: TestContext,
  token: string,
  fingerprint?: string,
  week?: string,
): Promise<CallResult<WeeklyReportMineDto>> =>
  call<WeeklyReportMineDto>(ctx, 'POST', `/weekly-report/sign${weekQuery(week)}`, {
    token,
    body: { strokes: STROKES, fingerprint: fingerprint ?? (await mine(ctx, token, week)).fingerprint },
  });

export const teamView = async (ctx: TestContext, token: string, week?: string): Promise<WeeklyReportTeamDto> =>
  dataOf(await call<WeeklyReportTeamDto>(ctx, 'GET', `/weekly-report/admin/team${weekQuery(week)}`, { token }));

/** 이번 주 취합을 요청한다. body를 비우면 설정의 기본 기한으로 */
export const requestCollection = (ctx: TestContext, token: string, body: unknown = {}) =>
  call<WeeklyReportTeamDto>(ctx, 'POST', '/weekly-report/admin/collections', { token, body });

export const options = async (ctx: TestContext, token: string): Promise<WeeklyReportOptionsDto> =>
  dataOf(await call<WeeklyReportOptionsDto>(ctx, 'GET', '/weekly-report/admin/options', { token }));

export const putProjects = (ctx: TestContext, token: string, projects: unknown) =>
  call<WeeklyReportOptionsDto>(ctx, 'PUT', '/weekly-report/admin/projects', { token, body: { projects } });

export const putKinds = (ctx: TestContext, token: string, kinds: unknown) =>
  call<WeeklyReportOptionsDto>(ctx, 'PUT', '/weekly-report/admin/kinds', { token, body: { kinds } });

/** 이름만으로 프로젝트를 만든다. kind는 구분 이름(없으면 구분 미정). 만든 순서대로 id를 돌려준다. */
export async function makeProjects(
  ctx: TestContext,
  token: string,
  projects: readonly { name: string; kind?: string }[],
): Promise<Record<string, string>> {
  const { kinds } = await options(ctx, token);
  const kindId = (name?: string) => kinds.find((kind) => kind.name === name)?.id ?? null;
  const saved = dataOf(
    await putProjects(ctx, token, projects.map(({ name, kind }) => ({ id: null, name, kindId: kindId(kind) }))),
  );
  return Object.fromEntries(saved.projects.map((project) => [project.name, project.id]));
}

export const compile = async (ctx: TestContext, token: string, week?: string): Promise<WeeklyReportCompileDto> =>
  dataOf(await call<WeeklyReportCompileDto>(ctx, 'GET', `/weekly-report/admin/compile${weekQuery(week)}`, { token }));

export const putCompile = (ctx: TestContext, token: string, what: 'project' | 'summary' | 'kind', body: object) =>
  call<WeeklyReportCompileDto>(ctx, 'PUT', `/weekly-report/admin/compile/${what}`, {
    token,
    body: { week: THIS_WEEK, ...body },
  });

/** 프로젝트마다 모든 사람의 글과, 구분을 모두 정리한다. 구분 미정은 첫 구분에 넣는다. */
export async function compileAll(ctx: TestContext, token: string, week: string = THIS_WEEK): Promise<void> {
  const first = await compile(ctx, token, week);
  for (const project of first.projects) {
    if (project.kindId === null) {
      dataOf(await putCompile(ctx, token, 'kind', { week, key: project.key, kindId: first.kinds[0]?.id }));
    }
    for (const person of project.people) {
      dataOf(
        await putCompile(ctx, token, 'project', {
          week,
          key: project.key,
          userId: person.userId,
          now: `${project.name} ${person.nickname} 정리한 금주`,
          next: `${project.name} ${person.nickname} 정리한 차주`,
          issue: '',
          source: person.source,
          done: true,
        }),
      );
    }
  }
  const second = await compile(ctx, token, week);
  for (const summary of second.summaries.filter((item) => item.projectKeys.length > 0)) {
    const kind = second.kinds.find((item) => item.id === summary.kindId);
    dataOf(
      await putCompile(ctx, token, 'summary', {
        week,
        kindId: summary.kindId,
        now: `${kind?.name} 요약 금주`,
        next: `${kind?.name} 요약 차주`,
        source: summary.source,
        done: true,
      }),
    );
  }
}

export const ledger = (ctx: TestContext, token: string, which: 'detail' | 'final', week?: string) =>
  call<WeeklyReportLedgerDto>(ctx, 'GET', `/weekly-report/admin/ledger/${which}${weekQuery(week)}`, { token });

export async function openLedger(dto: WeeklyReportLedgerDto): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(dto.base64, 'base64') as unknown as ArrayBuffer);
  return workbook;
}
