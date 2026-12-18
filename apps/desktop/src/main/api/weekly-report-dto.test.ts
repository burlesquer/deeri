import { describe, expect, it } from 'vitest';
import {
  weeklyReportCollectionMemberDtoSchema,
  weeklyReportCompileDtoSchema,
  weeklyReportLedgerDtoSchema,
  weeklyReportMemberDetailDtoSchema,
  weeklyReportMineDtoSchema,
  weeklyReportOptionsDtoSchema,
  weeklyReportOverviewDtoSchema,
  weeklyReportPreviousDtoSchema,
  weeklyReportSignatureDtoSchema,
  weeklyReportStatusDtoSchema,
  weeklyReportTeamDtoSchema,
} from './weekly-report-dto';

const AT = '2026-12-16T01:00:00.000Z';
const COLLECTION = { id: 'c1', scope: '2026-12-14', requestedAt: AT, deadline: '2026-12-18T08:30:00.000Z', state: 'active', open: true, total: 2, signed: 1 };
const WEEK = {
  weekStart: '2026-12-14',
  weekEnd: '2026-12-18',
  isCurrent: true,
  collection: null,
  defaultDeadline: '2026-12-18T08:30:00.000Z',
};
const ENTRY = {
  id: 'e1',
  projectId: null,
  projectName: '사내 교육',
  now: ' - 자료 작성',
  next: '',
  status: 'doing',
  progress: null,
  issue: '',
};
const MEMBER = {
  userId: 'u1',
  nickname: '호두',
  name: null,
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  status: 'pending',
  signedAt: null,
  askedAgain: false,
  entryCount: 1,
  left: false,
};
const STROKES = [[{ x: 0.1, y: 0.9 }]];

describe('weekly report response schemas', () => {
  it('accepts the overview and refuses one without its badge', () => {
    const overview = { isManager: false, managerNickname: '바기', badge: true };
    expect(weeklyReportOverviewDtoSchema.safeParse(overview).success).toBe(true);
    expect(weeklyReportOverviewDtoSchema.safeParse({ ...overview, badge: undefined }).success).toBe(false);
  });

  it('accepts my week and refuses an unknown sign status', () => {
    const mine = {
      week: WEEK,
      managerNickname: '바기',
      projects: [{ id: 'p1', name: '출입 관리' }],
      entries: [ENTRY],
      fingerprint: 'f',
      status: 'deemed',
      signedAt: null,
      editable: false,
      askedAgain: false,
      awaitedWeek: '2026-12-07',
    };
    expect(weeklyReportMineDtoSchema.safeParse(mine).success).toBe(true);
    const requested = { ...mine, week: { ...WEEK, collection: COLLECTION }, status: null };
    expect(weeklyReportMineDtoSchema.safeParse(requested).success).toBe(true);
    expect(weeklyReportMineDtoSchema.safeParse({ ...mine, week: { ...WEEK, collection: undefined } }).success).toBe(false);
    expect(weeklyReportMineDtoSchema.safeParse({ ...mine, status: 'submitted' }).success).toBe(false);
  });

  it('accepts a first week that has nothing to import', () => {
    expect(weeklyReportPreviousDtoSchema.safeParse({ weekStart: null, weekEnd: null, entries: [] }).success).toBe(true);
  });

  it('refuses signature points outside the paper', () => {
    const signature = { week: WEEK, signedAt: AT, strokes: STROKES, entries: [ENTRY] };
    expect(weeklyReportSignatureDtoSchema.safeParse(signature).success).toBe(true);
    expect(weeklyReportSignatureDtoSchema.safeParse({ ...signature, strokes: [[{ x: 1.2, y: 0 }]] }).success).toBe(false);
  });

  it('accepts the status, team and member views', () => {
    expect(weeklyReportStatusDtoSchema.safeParse({ week: WEEK, members: [{ ...MEMBER, entries: [ENTRY] }] }).success).toBe(true);
    expect(weeklyReportStatusDtoSchema.safeParse({ week: WEEK, members: [MEMBER] }).success).toBe(false);
    const team = {
      week: WEEK,
      members: [MEMBER],
      compile: { projects: { total: 2, done: 1 }, kinds: { total: 1, done: 0 }, undecided: 1 },
      detailReady: false,
      finalReady: false,
      activeWeek: null,
    };
    expect(weeklyReportTeamDtoSchema.safeParse(team).success).toBe(true);
    expect(weeklyReportTeamDtoSchema.safeParse({ ...team, finalReady: undefined }).success).toBe(false);
    const detail = { week: WEEK, member: MEMBER, entries: [ENTRY], strokes: null };
    expect(weeklyReportMemberDetailDtoSchema.safeParse(detail).success).toBe(true);
  });

  it('accepts what one person signed in a past collection', () => {
    const { entryCount: _count, ...member } = MEMBER;
    const past = { collection: COLLECTION, member: { ...member, status: 'signed', signedAt: AT, left: true }, entries: [ENTRY], strokes: STROKES };
    expect(weeklyReportCollectionMemberDtoSchema.safeParse(past).success).toBe(true);
    expect(weeklyReportCollectionMemberDtoSchema.safeParse({ ...past, member: { ...past.member, left: undefined } }).success).toBe(false);
  });

  it('accepts the compile view and refuses an unknown state', () => {
    const person = { userId: 'u1', nickname: '호두', personName: '이하늘', entries: [ENTRY], draft: null, state: 'todo', source: 's' };
    const project = { key: 'p1', name: '출입 관리', direct: false, kindId: null, people: [person], state: 'todo' };
    const summary = { kindId: 'k1', projectKeys: ['p1'], draft: { now: '', next: '' }, state: 'stale', source: 's' };
    const compile = { week: WEEK, kinds: [{ id: 'k1', name: '개발' }], projects: [project], summaries: [summary] };
    expect(weeklyReportCompileDtoSchema.safeParse(compile).success).toBe(true);
    expect(weeklyReportCompileDtoSchema.safeParse({ ...compile, projects: [{ ...project, state: 'draft' }] }).success).toBe(false);
    const without = { ...project, people: [{ ...person, source: undefined }] };
    expect(weeklyReportCompileDtoSchema.safeParse({ ...compile, projects: [without] }).success).toBe(false);
  });

  it('accepts options, and refuses an empty Excel file', () => {
    const options = { projects: [{ id: 'p1', name: '출입 관리', kindId: null }], kinds: [{ id: 'k1', name: '개발' }] };
    expect(weeklyReportOptionsDtoSchema.safeParse(options).success).toBe(true);
    expect(weeklyReportLedgerDtoSchema.safeParse({ fileName: '주간보고_20261218.xlsx', base64: 'UEs=' }).success).toBe(true);
    expect(weeklyReportLedgerDtoSchema.safeParse({ fileName: '주간보고_20261218.xlsx', base64: '' }).success).toBe(false);
  });
});
