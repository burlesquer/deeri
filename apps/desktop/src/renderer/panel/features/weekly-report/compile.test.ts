import type { WeeklyReportCompileDto, WeeklyReportCompileEntryDto, WeeklyReportCompileProjectDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  isEdited,
  kindNav,
  nextTarget,
  previousTarget,
  projectBase,
  projectNav,
  projectQuotes,
  quoteGroups,
  summaryBase,
  summaryQuotes,
  tabProgress,
  UNDECIDED,
  type CompileTarget,
} from './compile-model';

const entry = (id: string, nickname: string, now: string, next = ''): WeeklyReportCompileEntryDto => ({
  id,
  projectId: 'p',
  projectName: '출입 관리',
  now,
  next,
  status: 'doing',
  progress: null,
  issue: '',
  userId: nickname,
  nickname,
  personName: nickname,
});

const project = (key: string, over: Partial<WeeklyReportCompileProjectDto> = {}): WeeklyReportCompileProjectDto => ({
  key,
  name: key,
  direct: false,
  kindId: 'dev',
  entries: [entry(`${key}1`, '호두', `${key} 한 일`, `${key} 할 일`)],
  draft: null,
  state: 'todo',
  source: `${key}-source`,
  ...over,
});

const DATA: WeeklyReportCompileDto = {
  week: {
    weekStart: '2026-12-14', weekEnd: '2026-12-18', isCurrent: true,
    collection: null, defaultDeadline: '2026-12-18T08:30:00.000Z',
  },
  kinds: [{ id: 'dev', name: '개발' }, { id: 'ops', name: '운영' }],
  projects: [
    project('출입'),
    project('방송', { draft: { now: '정리한 글', next: '', issue: '' }, state: 'done' }),
    project('교육', { direct: true, kindId: null, state: 'stale' }),
    project('회의', { direct: true, kindId: null }),
  ],
  summaries: [
    { kindId: 'dev', projectKeys: ['출입', '방송'], draft: null, state: 'todo', source: 'dev-source' },
    { kindId: 'ops', projectKeys: [], draft: null, state: 'todo', source: 'ops-source' },
  ],
};

describe('navigation lists', () => {
  it('describes each project', () => {
    expect(projectNav(DATA)).toEqual([
      { id: '출입', name: '출입', meta: '1명' },
      { id: '방송', name: '방송', meta: '1명 · 정리함' },
      { id: '교육', name: '교육', meta: '1명 · 글이 바뀜' },
      { id: '회의', name: '회의', meta: '1명 · 직접 입력' },
    ]);
  });

  it('puts the undecided ones first, only when there are any, then describes each kind', () => {
    expect(kindNav(DATA)).toEqual([
      { id: UNDECIDED, name: '구분 미정', meta: '프로젝트 2개' },
      { id: 'dev', name: '개발', meta: '프로젝트 2개' },
      { id: 'ops', name: '운영', meta: '프로젝트 0개' },
    ]);
    const decided = { ...DATA, projects: DATA.projects.slice(0, 2) };
    expect(kindNav(decided)).toHaveLength(2);
  });

  it('counts every project, and only the kinds that have one', () => {
    expect(tabProgress(DATA, 'project')).toBe('프로젝트별 4개 중 1개 정리함');
    expect(tabProgress(DATA, 'kind')).toBe('통합 1개 중 0개 정리함');
  });
});

describe('moving on', () => {
  const at = (tab: CompileTarget['tab'], id: string): CompileTarget => ({ tab, id });

  it('goes through the projects, then the kinds, then ends', () => {
    expect(nextTarget(DATA, at('project', '출입'))).toEqual(at('project', '방송'));
    // 구분을 먼저 정해야 요약을 쓸 수 있으므로 구분 미정이 맨 앞이다.
    expect(nextTarget(DATA, at('project', '회의'))).toEqual(at('kind', UNDECIDED));
    expect(nextTarget(DATA, at('kind', UNDECIDED))).toEqual(at('kind', 'dev'));
    // 프로젝트가 없는 「운영」은 건너뛴다.
    expect(nextTarget(DATA, at('kind', 'dev'))).toBeNull();
    expect(previousTarget(DATA, at('kind', 'dev'))).toEqual(at('kind', UNDECIDED));
    expect(previousTarget(DATA, at('kind', UNDECIDED))).toEqual(at('project', '회의'));
    expect(previousTarget(DATA, at('project', '출입'))).toBeNull();
  });
});

describe('texts', () => {
  it('starts from what the members wrote and keeps what the manager wrote', () => {
    const [first, second] = DATA.projects;
    expect(projectBase(first!)).toEqual({ now: '출입 한 일', next: '출입 할 일', issue: '' });
    expect(projectBase(second!)).toEqual({ now: '정리한 글', next: '', issue: '' });
  });

  it('leaves a summary empty until the manager writes it', () => {
    expect(summaryBase(DATA, 'dev')).toEqual({ now: '', next: '', issue: '' });
    const written = { ...DATA, summaries: [{ ...DATA.summaries[0]!, draft: { now: '요약', next: '계획' } }] };
    expect(summaryBase(written, 'dev')).toEqual({ now: '요약', next: '계획', issue: '' });
  });

  it('notices an edit but not the same text', () => {
    const base = { now: 'ㄱ', next: '', issue: '' };
    expect(isEdited(base, { ...base })).toBe(false);
    expect(isEdited(base, { ...base, next: 'ㄴ' })).toBe(true);
  });
});

describe('quotes', () => {
  const box = { width: 330, height: 590 };

  it('gives every person a page of their own', () => {
    const busy = project('출입', {
      entries: [entry('a', '도토리', '가'), entry('b', '호두', '나', '다'), entry('c', '호두', '라')],
    });
    const pages = projectQuotes(busy, box);
    expect(pages.map((page) => [page.title, page.group.name])).toEqual([
      ['팀원이 쓴 글', '도토리'],
      ['팀원이 쓴 글', '호두'],
    ]);
    expect(pages[1]!.quotes.map((quote) => [quote.id, quote.parts.map((part) => part.kind)])).toEqual([
      ['b', ['now', 'next']],
      ['c', ['now']],
    ]);
  });

  it('continues a long text on the next page under the same person', () => {
    const long = Array.from({ length: 50 }, (_, index) => `일 ${index}`).join('\n');
    const pages = projectQuotes(project('출입', { entries: [entry('a', '호두', long)] }), box);
    expect(pages.length).toBeGreaterThan(1);
    expect(new Set(pages.map((page) => page.group.id)).size).toBe(1);
    expect(pages.map((page) => page.quotes[0]!.parts[0]!.text).join('\n')).toBe(long);
    // 한 쪽(590) 안에: 머리 62 + 「이번 주」 이름표 26을 빼면 27줄
    expect(pages[0]!.quotes[0]!.parts[0]!.text.split('\n').length).toBeLessThanOrEqual(27);
  });

  it('lists who can be picked, each with only the pages of their own text', () => {
    const long = Array.from({ length: 50 }, (_, index) => `일 ${index}`).join('\n');
    const entries = [entry('a', '도토리', long), entry('b', '호두', '나'), entry('c', '호두', '다')];
    const pages = projectQuotes(project('출입', { entries }), box);
    const groups = quoteGroups(pages);
    expect(pages.length).toBeGreaterThan(2);
    expect(groups.map(({ name, pages: own }) => [name, own.length])).toEqual([
      ['도토리', pages.length - 1],
      ['호두', 1],
    ]);
    expect(groups.flatMap(({ pages: own }) => own)).toEqual(pages);
    expect(quoteGroups(summaryQuotes(DATA, 'dev', box)).map(({ id, pages: own }) => [id, own.length])).toEqual([
      ['출입', 1],
      ['방송', 1],
    ]);
    expect(quoteGroups([])).toEqual([]);
  });

  it('gives every project of a kind a page of its own', () => {
    expect(summaryQuotes(DATA, 'dev', box).map((page) => page.projectKey)).toEqual(['출입', '방송']);
    expect(summaryQuotes(DATA, UNDECIDED, box).map((page) => page.projectKey)).toEqual(['교육', '회의']);
    expect(summaryQuotes(DATA, 'ops', box)).toEqual([]);
  });

  const summaryOf = (entries: WeeklyReportCompileEntryDto[], draft: WeeklyReportCompileProjectDto['draft'] = null) =>
    summaryQuotes({ ...DATA, projects: [project('출입', { entries, draft })] }, 'dev', box);

  it('names who wrote for each project, once each, on every page of it', () => {
    const entries = [entry('a', '도토리', '가'), entry('b', '호두', '나'), entry('c', '도토리', '다')];
    expect(summaryOf(entries)[0]!.quotes[0]!.byline).toBe('쓴 사람 · 도토리, 호두');
    const long = Array.from({ length: 80 }, (_, index) => `일 ${index}`).join('\n');
    const pages = summaryOf(entries, { now: long, next: '', issue: '' });
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.map((page) => page.quotes[0]!.byline)).toEqual(pages.map(() => '쓴 사람 · 도토리, 호두'));
    expect(projectQuotes(project('출입', { entries }), box)[0]!.quotes[0]!.byline).toBe('');
  });

  it('leaves room for the names: the more lines they take, the less text fits on a page', () => {
    const long = Array.from({ length: 80 }, (_, index) => `일 ${index}`).join('\n');
    const linesOnFirstPage = (authors: number): number => {
      const entries = Array.from({ length: authors }, (_, index) => entry(`e${index}`, `닉네임${index}`, '가'));
      return summaryOf(entries, { now: long, next: '', issue: '' })[0]!.quotes[0]!.parts[0]!.text.split('\n').length;
    };
    expect(linesOnFirstPage(12)).toBeLessThan(linesOnFirstPage(1));
  });

  it('counts the head again when 「다음 주」 starts a page', () => {
    // 이번 주 글이 첫 쪽을 채워 다음 주 글이 둘째 쪽으로 넘어간다: 그 쪽에도 머리와 쓴 사람 줄이 그려진다.
    const lines = (count: number): string => Array.from({ length: count }, (_, index) => `일 ${index}`).join('\n');
    const pages = summaryOf([entry('a', '호두', '가')], { now: lines(20), next: lines(40), issue: '' });
    const onNextPages = pages.slice(1).map((page) => page.quotes[0]!.parts[0]!.text.split('\n').length);
    // 한 쪽(590) 안에: 머리 88 + 쓴 사람 33 + 「다음 주」 이름표 26 = 147을 빼면 24줄
    expect(Math.max(...onNextPages)).toBeLessThanOrEqual(24);
  });
});
