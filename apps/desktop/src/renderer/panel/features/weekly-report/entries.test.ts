import type { WeeklyReportEntryDto, WeeklyReportProjectDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { entryMeta, entryStatusText, summaryLine } from './entry-rows';
import {
  cleanProgressInput,
  DIRECT_PROJECT,
  initialEntryForm,
  projectChoices,
  unwrittenProjects,
  validateEntryForm,
  type EntryFormValues,
} from './entry-form';

const PROJECTS: WeeklyReportProjectDto[] = [
  { id: 'p1', name: '출입 관리' },
  { id: 'p2', name: '안내 방송' },
];
const ENTRY: WeeklyReportEntryDto = {
  id: 'e1',
  projectId: 'p1',
  projectName: '출입 관리',
  now: '[출입 기록 조회]\n - 조회 추가',
  next: '',
  status: 'doing',
  progress: 70,
  issue: '',
};

describe('entry rows', () => {
  it('summarises the first line without brackets or bullets and says when there is more', () => {
    expect(summaryLine(ENTRY)).toBe('출입 기록 조회 외');
    expect(summaryLine({ now: ' - 점검표 추가', next: '' })).toBe('점검표 추가');
    expect(summaryLine({ now: '\n\n* 회의', next: '' })).toBe('회의');
  });

  it('falls back to the plan when nothing was done this week', () => {
    expect(summaryLine({ now: '', next: ' - 견적 비교' })).toBe('다음 주: 견적 비교');
    expect(summaryLine({ now: '', next: '' })).toBe('');
  });

  it('writes the status with the progress only when there is one', () => {
    expect(entryStatusText(ENTRY)).toBe('진행 중 70%');
    expect(entryStatusText({ status: 'doing', progress: null })).toBe('진행 중');
    expect(entryStatusText({ status: 'done', progress: null })).toBe('완료');
  });

  it('marks typed-in projects', () => {
    expect(entryMeta(ENTRY)).toEqual(['출입 기록 조회 외', '진행 중 70%']);
    expect(entryMeta({ ...ENTRY, projectId: null })).toEqual(['직접 입력', '출입 기록 조회 외', '진행 중 70%']);
  });
});

describe('entry form', () => {
  it('starts a new entry with no project chosen', () => {
    expect(initialEntryForm(null, PROJECTS)).toEqual({
      projectId: '', projectName: '', now: '', next: '', status: 'doing', progress: '', issue: '',
    });
  });

  it('starts with typing the name when the team has no projects', () => {
    expect(initialEntryForm(null, []).projectId).toBe(DIRECT_PROJECT);
  });

  it('turns a project that left the list into a typed-in name', () => {
    const form = initialEntryForm({ ...ENTRY, projectId: 'gone', projectName: '예전 일' }, PROJECTS);
    expect(form).toMatchObject({ projectId: DIRECT_PROJECT, projectName: '예전 일', progress: '70' });
    expect(initialEntryForm(ENTRY, PROJECTS)).toMatchObject({ projectId: 'p1', projectName: '' });
  });

  it('offers the direct input last', () => {
    expect(projectChoices(PROJECTS).map((choice) => choice.label)).toEqual(['출입 관리', '안내 방송', '직접 입력']);
  });

  it('leaves out the projects already written this week, except the one being edited', () => {
    const names = (editing: typeof ENTRY | null) => unwrittenProjects(PROJECTS, [ENTRY], editing).map((project) => project.name);
    expect(names(null)).toEqual(['안내 방송']);
    expect(names(ENTRY)).toEqual(['출입 관리', '안내 방송']);
    // 고를 것이 남지 않으면 새 업무는 직접 입력으로 연다.
    expect(initialEntryForm(null, unwrittenProjects([PROJECTS[0]!], [ENTRY], null)).projectId).toBe(DIRECT_PROJECT);
  });

  it('keeps only a percentage up to 100', () => {
    expect(cleanProgressInput('7a0%')).toBe('70');
    expect(cleanProgressInput('1234')).toBe('100');
    expect(cleanProgressInput('007')).toBe('7');
    expect(cleanProgressInput('')).toBe('');
    expect(cleanProgressInput('0')).toBe('0');
  });

  const filled: EntryFormValues = {
    projectId: 'p1', projectName: '', now: ' - 일', next: '', status: 'done', progress: '', issue: '',
  };

  it('builds the request and keeps the indentation', () => {
    expect(validateEntryForm(filled)).toEqual({
      ok: true,
      data: { projectId: 'p1', projectName: '', now: ' - 일', next: '', status: 'done', progress: null, issue: '' },
    });
    expect(validateEntryForm({ ...filled, projectId: DIRECT_PROJECT, projectName: ' 교육 ', progress: '30' })).toMatchObject({
      ok: true,
      data: { projectId: null, projectName: '교육', progress: 30 },
    });
  });

  it('asks for a project, a name and some text', () => {
    expect(validateEntryForm({ ...filled, projectId: '' })).toEqual({ ok: false, errors: { projectId: '프로젝트를 골라 주세요.' } });
    expect(validateEntryForm({ ...filled, projectId: DIRECT_PROJECT })).toEqual({
      ok: false, errors: { projectName: '프로젝트 이름을 입력해 주세요.' },
    });
    const empty = validateEntryForm({ ...filled, now: ' \n' });
    expect(empty).toEqual({ ok: false, errors: { now: '이번 주 한 일이나 다음 주 할 일을 적어 주세요.' } });
  });
});
