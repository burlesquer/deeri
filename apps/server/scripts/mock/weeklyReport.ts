import { joinEntryTexts } from '@deeri/shared';
import type {
  WeeklyReportCompileDto,
  WeeklyReportMineDto,
  WeeklyReportOptionsDto,
  WeeklyReportTeamDto,
} from '@deeri/shared';
import { currentWeek, dateStart, momentOf, previousWeekOf } from '../../src/features/weekly-report/week.js';
import type { MockActor } from './actor.js';
import { MOCK_ADMIN_LOGIN, MOCK_AGAIN_LOGIN, MOCK_AWAY_LOGIN } from './plan.js';
import { MOCK_SIGNATURE } from './signature.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const COLLECTIONS = '/weekly-report/admin/collections';
const [MONDAY, TUESDAY, THURSDAY, FRIDAY] = [1, 2, 4, 5];
/** 업무를 적지 않는 사람: 서명하려면 먼저 적어야 한다 */
const WRITES_NOTHING = 'mock_member6';
/** 이번 주 취합은 적어도 이만큼 남아 있게 한다. */
const MIN_LEFT = DAY;

const KINDS = ['개발', '운영', '공통'];
const PROJECTS = [
  { name: '출입 관리', kind: '개발' },
  { name: '시설 점검', kind: '운영' },
  { name: '안내 화면', kind: '개발' },
  { name: '사내 교육', kind: '공통' },
];
const WORK = [
  { now: ' - 조회 화면 추가\n - 목록 정렬 고침', next: ' - 현장 시험', progress: 70, issue: '' },
  { now: ' - 정기 점검 12곳', next: ' - 남은 4곳 점검', progress: 75, issue: '부품 입고가 늦습니다.' },
  { now: ' - 시안 확정', next: ' - 화면 만들기', progress: 30, issue: '' },
  { now: ' - 교육 자료 정리', next: ' - 1차 교육', progress: null, issue: '' },
];
/** 목록에 없는 이름을 직접 적은 업무. 그 이름으로 따로 정리한다. */
const DIRECT_PROJECT = '회의실 예약 개선';

const at = <T>(list: readonly T[], index: number): T => list[index % list.length] as T;

const AREAS = ['출입 기록', '방문 예약', '출입증 발급', '권한 관리', '알림 발송', '통계 화면', '관리자 화면', '모바일 화면'];
const TASKS = ['조회 조건 추가', '목록 정렬 고침', '오류 문구 정리', '시험 항목 작성', '응답 속도 개선'];
/** 한 화면에 다 들어오지 않는 긴 글: 쪽을 넘겨 봐야 한다. */
const longText = (lines: number, from = 0): string =>
  Array.from({ length: lines }, (_, index) => ` - ${at(AREAS, from + index)} ${at(TASKS, Math.floor((from + index) / AREAS.length))}`).join('\n');

interface Extra {
  projectName: string;
  now: string;
  next: string;
  progress: number | null;
  issue?: string;
}

/**
 * 이번 주에만 더 적는 업무. 넘겨 봐야 하는 양을 만든다:
 * 관리자는 업무가 목록 한 쪽보다 많고 한 업무의 글이 길다. 서명하지 않은 팀원 하나도 같은 프로젝트에 긴 글을 적었다(정리 화면).
 */
const EXTRA: Readonly<Record<string, readonly Extra[]>> = {
  [MOCK_ADMIN_LOGIN]: [
    { projectName: '출입 관리', now: longText(40), next: longText(16, 3), progress: 55, issue: '시험 서버 일정을 조율하고 있습니다.' },
    { projectName: '안내 화면', now: ' - 안내 문구 검토\n - 글꼴 크기 조정', next: ' - 현장 화면 시험', progress: 40 },
    { projectName: '사내 교육', now: ' - 신규 입사자 교육 자료 고침', next: ' - 2차 교육 일정 잡기', progress: null },
    { projectName: '주차 안내 개선', now: ' - 주차 구역 안내도 초안', next: ' - 안내도 검토 요청', progress: 20 },
    { projectName: '비품 관리', now: ' - 비품 목록 정리\n - 낡은 장비 교체 신청', next: '', progress: 100 },
    { projectName: '시설 점검', now: ' - 점검 결과 보고서 검토', next: ' - 보완 항목 확인', progress: 60 },
    { projectName: '문서 정리', now: ' - 운영 문서 목차 정리', next: ' - 낡은 문서 고침', progress: 30 },
    { projectName: '장애 대응', now: ' - 지난달 장애 기록 정리', next: ' - 재발 방지 항목 점검', progress: 50 },
  ],
  mock_member2: [
    { projectName: '출입 관리', now: longText(32, 5), next: longText(12, 1), progress: 45 },
    { projectName: '주차 안내 개선', now: ' - 현장 사진 촬영', next: ' - 안내판 위치 정하기', progress: 10 },
  ],
};

interface Week {
  actor: MockActor;
  week: string;
  people: readonly string[];
}

async function setUp(actor: MockActor): Promise<void> {
  const { kinds } = await actor.as<WeeklyReportOptionsDto>(MOCK_ADMIN_LOGIN, 'PUT', '/weekly-report/admin/kinds', {
    kinds: KINDS.map((name) => ({ id: null, name })),
  });
  await actor.as(MOCK_ADMIN_LOGIN, 'PUT', '/weekly-report/admin/projects', {
    projects: PROJECTS.map(({ name, kind }) => ({
      id: null,
      name,
      kindId: kinds.find((item) => item.name === kind)?.id ?? null,
    })),
  });
}

async function write({ actor, people }: Week): Promise<void> {
  for (const [index, loginId] of people.entries()) {
    if (loginId === WRITES_NOTHING) continue;
    const add = (offset: number, projectName: string) =>
      actor.as(loginId, 'POST', '/weekly-report/entries', {
        ...at(WORK, offset),
        projectId: null,
        projectName,
        status: offset % 3 === 2 ? 'done' : 'doing',
      });
    await add(index, at(PROJECTS, index).name);
    await add(index + 1, index === 1 ? DIRECT_PROJECT : at(PROJECTS, index + 1).name);
  }
}

/** 한 주에 같은 프로젝트는 한 번만 적으므로, 이미 적은 프로젝트는 그 업무를 고쳐 쓴다. */
async function writeMore({ actor }: Week): Promise<void> {
  for (const [loginId, extras] of Object.entries(EXTRA)) {
    for (const extra of extras) {
      const { entries } = await actor.as<WeeklyReportMineDto>(loginId, 'GET', '/weekly-report/mine');
      const written = entries.find((entry) => entry.projectName === extra.projectName);
      const body = { issue: '', ...extra, projectId: null, status: extra.progress === 100 ? 'done' : 'doing' };
      await actor.as(loginId, written ? 'PUT' : 'POST', `/weekly-report/entries${written ? `/${written.id}` : ''}`, body);
    }
  }
}

/** again: 열려 있는 취합(replaces)에 더하거나, 몇 사람만 골라 요청할 때 */
async function request(
  { actor, week }: Week,
  deadline: number,
  again: { replaces?: string; userIds?: readonly string[] } = {},
): Promise<string> {
  const body = { week, deadline: new Date(deadline).toISOString(), ...again };
  const view = await actor.as<WeeklyReportTeamDto>(MOCK_ADMIN_LOGIN, 'POST', COLLECTIONS, body);
  if (!view.week.collection) throw new Error('mock seed: no weekly collection');
  return view.week.collection.id;
}

async function signAll({ actor }: Week, people: readonly string[]): Promise<void> {
  for (const loginId of people.filter((person) => person !== WRITES_NOTHING)) {
    const { fingerprint } = await actor.as<WeeklyReportMineDto>(loginId, 'GET', '/weekly-report/mine');
    await actor.as(loginId, 'POST', '/weekly-report/sign', { strokes: MOCK_SIGNATURE, fingerprint });
  }
}

const joined = (parts: readonly string[]): string => parts.filter((part) => part.trim() !== '').join('\n');

/** 그 주의 정리를 끝까지 한다: 최종 엑셀을 받을 수 있게 된다. */
async function compile({ actor, week }: Week): Promise<void> {
  const put = (what: string, body: object) =>
    actor.as<WeeklyReportCompileDto>(MOCK_ADMIN_LOGIN, 'PUT', `/weekly-report/admin/compile/${what}`, { week, ...body });
  const view = () =>
    actor.as<WeeklyReportCompileDto>(MOCK_ADMIN_LOGIN, 'GET', `/weekly-report/admin/compile?week=${week}`);

  const first = await view();
  for (const { key, kindId, people } of first.projects) {
    if (kindId === null) await put('kind', { key, kindId: first.kinds[0]?.id });
    for (const { userId, entries, source } of people) {
      await put('project', { key, userId, ...joinEntryTexts(entries), source, done: true });
    }
  }
  const { projects, summaries } = await view();
  for (const { kindId, projectKeys, source } of summaries) {
    if (projectKeys.length === 0) continue;
    const names = projects.filter(({ key }) => projectKeys.includes(key)).map(({ name }) => ` - ${name}`);
    await put('summary', { kindId, now: joined(names), next: ' - 이어서 진행', source, done: true });
  }
}

/** 화요일에 적고 목요일 10시에 요청해 금요일 17:00에 기한이 지난 주 */
async function pastWeek(target: Week, signers: readonly string[]): Promise<string> {
  const { actor, week } = target;
  actor.goTo(momentOf(week, TUESDAY, '15:00'));
  await write(target);
  actor.goTo(momentOf(week, THURSDAY, '10:00'));
  const id = await request(target, momentOf(week, FRIDAY, '17:00'));
  actor.goTo(momentOf(week, THURSDAY, '14:00'));
  await signAll(target, signers);
  return id;
}

/** 이번 주: 한 번 회수하고 다시 요청했다. 몇 사람이 서명했고, 한 사람은 다시 서명해 달라는 요청을 받았다. 넘겨 봐야 하는 긴 글도 여기에 있다. */
async function thisWeek(target: Week, now: number): Promise<void> {
  const { actor, week } = target;
  // 월요일 0시 직후에 채워도 모두 이번 주 안의 일이 되게 한다.
  const from = Math.max(dateStart(week), now - 6 * HOUR);
  const moment = (part: number): number => from + Math.floor((now - from) * part);

  actor.goTo(moment(0));
  await write(target);
  await writeMore(target);
  const friday = momentOf(week, FRIDAY, '17:00');
  const deadline = friday > now + MIN_LEFT ? friday : now + 2 * DAY;
  actor.goTo(moment(0.1));
  const recalled = await request(target, deadline);
  actor.goTo(moment(0.2));
  await actor.as(MOCK_ADMIN_LOGIN, 'POST', `${COLLECTIONS}/${recalled}/recall`);
  actor.goTo(moment(0.4));
  const id = await request(target, deadline);
  actor.goTo(moment(0.6));
  await signAll(target, ['mock_member1', 'mock_member5', MOCK_AGAIN_LOGIN]);
  actor.goTo(moment(0.8));
  await request(target, deadline, { replaces: id, userIds: [actor.userIdOf(MOCK_AGAIN_LOGIN)] });
}

/**
 * 주간보고서: 네 주.
 *  - 3주 전: 업무를 적은 사람은 모두 서명했고 정리까지 끝났다(최종 엑셀을 받을 수 있다).
 *  - 2주 전: 두 사람은 서명하지 않아 자동 서명됐다.
 *  - 지난주: 다섯 사람은 서명하지 않아 자동 서명됐다.
 *  - 이번 주: 서명을 받는 중 (한 번에 한 주만 취합한다)
 */
export async function seedWeeklyReport(actor: MockActor, people: readonly string[], now: number): Promise<void> {
  const week = currentWeek(now);
  const lastWeek = previousWeekOf(week);
  const twoWeeksAgo = previousWeekOf(lastWeek);
  const threeWeeksAgo = previousWeekOf(twoWeeksAgo);
  const of = (target: string): Week => ({ actor, week: target, people });

  actor.goTo(momentOf(threeWeeksAgo, MONDAY, '09:00'));
  await setUp(actor);
  await pastWeek(of(threeWeeksAgo), people);
  actor.goTo(momentOf(threeWeeksAgo, FRIDAY, '18:00'));
  await compile(of(threeWeeksAgo));

  await pastWeek(of(twoWeeksAgo), people.filter((person) => !['mock_member2', MOCK_AWAY_LOGIN].includes(person)));
  await pastWeek(of(lastWeek), ['mock_member1', 'mock_member3', 'mock_member5', MOCK_AGAIN_LOGIN]);

  await thisWeek(of(week), now);
}
