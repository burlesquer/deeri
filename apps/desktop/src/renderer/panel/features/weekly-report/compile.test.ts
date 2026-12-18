import type {
  WeeklyReportCompileDto,
  WeeklyReportCompilePersonDto,
  WeeklyReportCompileProjectDto,
  WeeklyReportEntryDto,
} from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  isEdited,
  kindNav,
  firstPerson,
  nextTarget,
  personBase,
  previousTarget,
  projectNav,
  projectQuotes,
  quoteGroups,
  resolveTarget,
  summaryBase,
  summaryQuotes,
  tabProgress,
  UNDECIDED,
  type CompileTarget,
} from './compile-model';

const entry = (id: string, now: string, next = ''): WeeklyReportEntryDto => ({
  id,
  projectId: 'p',
  projectName: '출입 관리',
  now,
  next,
  status: 'doing',
  progress: null,
  issue: '',
});

/** 한 사람. 업무는 보통 하나다. */
const person = (
  nickname: string,
  entries: WeeklyReportEntryDto[],
  over: Partial<WeeklyReportCompilePersonDto> = {},
): WeeklyReportCompilePersonDto => ({
  userId: nickname,
  nickname,
  personName: nickname,
  entries,
  draft: null,
  state: 'todo',
  source: `${nickname}-source`,
  ...over,
});

const project = (key: string, over: Partial<WeeklyReportCompileProjectDto> = {}): WeeklyReportCompileProjectDto => ({
  key,
  name: key,
  direct: false,
  kindId: 'dev',
  people: [person('호두', [entry(`${key}1`, `${key} 한 일`, `${key} 할 일`)])],
  state: 'todo',
  ...over,
});

const DONE = { draft: { now: '정리한 글', next: '', issue: '' }, state: 'done' } as const;

const DATA: WeeklyReportCompileDto = {
  week: {
    weekStart: '2026-12-14', weekEnd: '2026-12-18', isCurrent: true,
    collection: null, defaultDeadline: '2026-12-18T08:30:00.000Z',
  },
  kinds: [{ id: 'dev', name: '개발' }, { id: 'ops', name: '운영' }],
  projects: [
    project('출입', { people: [person('도토리', [entry('a', '도토리 한 일')], DONE), person('호두', [entry('b', '호두 한 일', '호두 할 일')])] }),
    project('방송', { people: [person('호두', [entry('c', '방송 한 일')], DONE)], state: 'done' }),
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
      { id: '출입', name: '출입', meta: '2명 중 1명 정리' },
      { id: '방송', name: '방송', meta: '1명 · 정리함' },
      { id: '교육', name: '교육', meta: '1명 중 0명 정리 · 글이 바뀜' },
      { id: '회의', name: '회의', meta: '1명 중 0명 정리 · 직접 입력' },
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
  const at = (tab: CompileTarget['tab'], id: string, who: string | null = null): CompileTarget => ({ tab, id, person: who });

  it('goes through the people of each project, then the kinds, then ends', () => {
    expect(nextTarget(DATA, at('project', '출입', '도토리'))).toEqual(at('project', '출입', '호두'));
    expect(nextTarget(DATA, at('project', '출입', '호두'))).toEqual(at('project', '방송', '호두'));
    // 구분을 먼저 정해야 요약을 쓸 수 있으므로 구분 미정이 맨 앞이다.
    expect(nextTarget(DATA, at('project', '회의', '호두'))).toEqual(at('kind', UNDECIDED));
    expect(nextTarget(DATA, at('kind', UNDECIDED))).toEqual(at('kind', 'dev'));
    // 프로젝트가 없는 「운영」은 건너뛴다.
    expect(nextTarget(DATA, at('kind', 'dev'))).toBeNull();
    expect(previousTarget(DATA, at('kind', 'dev'))).toEqual(at('kind', UNDECIDED));
    expect(previousTarget(DATA, at('kind', UNDECIDED))).toEqual(at('project', '회의', '호두'));
    expect(previousTarget(DATA, at('project', '방송', '호두'))).toEqual(at('project', '출입', '호두'));
    expect(previousTarget(DATA, at('project', '출입', '도토리'))).toBeNull();
  });

  it('opens a project at the first person not done yet, or the first when all are', () => {
    expect(DATA.projects.map(firstPerson)).toEqual(['호두', '호두', '호두', '호두']);
    expect(resolveTarget(DATA, at('project', '출입'))).toEqual(at('project', '출입', '호두'));
    expect(resolveTarget(DATA, at('project', '출입', '도토리'))).toEqual(at('project', '출입', '도토리'));
    // 그 프로젝트에 없는 사람이나 사라진 항목은 있는 자리로 맞춘다.
    expect(resolveTarget(DATA, at('project', '방송', '도토리'))).toEqual(at('project', '방송', '호두'));
    expect(resolveTarget(DATA, at('project', '없음', '호두'))).toEqual(at('project', '출입', '호두'));
    expect(resolveTarget(DATA, at('kind', '없음', '호두'))).toEqual(at('kind', UNDECIDED));
    expect(firstPerson(project('빈', { people: [] }))).toBeNull();
  });
});

describe('texts', () => {
  it('starts from what the person wrote and keeps what the manager wrote', () => {
    const [done, todo] = DATA.projects[0]!.people;
    expect(personBase(todo!)).toEqual({ now: '호두 한 일', next: '호두 할 일', issue: '' });
    expect(personBase(done!)).toEqual({ now: '정리한 글', next: '', issue: '' });
    // 한 프로젝트를 여러 번 적을 수 있던 주의 업무는 이어서 하나로 본다.
    expect(personBase(person('호두', [entry('a', '가', '나'), entry('b', '다')]))).toEqual({ now: '가\n다', next: '나', issue: '' });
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

  it('gives every person a page of their own, with what they wrote even after the manager changed it', () => {
    const busy = project('출입', {
      people: [person('도토리', [entry('a', '가')], DONE), person('호두', [entry('b', '나', '다'), entry('c', '라')], { state: 'stale' })],
    });
    const pages = projectQuotes(busy, box);
    expect(pages.map((page) => [page.title, page.group.id, page.group.name])).toEqual([
      ['팀원이 쓴 글', '도토리', '도토리 · 정리함'],
      ['팀원이 쓴 글', '호두', '호두 · 글이 바뀜'],
    ]);
    expect(pages[0]!.quotes[0]!.parts[0]!.text).toBe('가');
    expect(pages[1]!.quotes.map((quote) => [quote.id, quote.parts.map((part) => part.kind)])).toEqual([
      ['b', ['now', 'next']],
      ['c', ['now']],
    ]);
  });

  it('continues a long text on the next page under the same person', () => {
    const long = Array.from({ length: 50 }, (_, index) => `일 ${index}`).join('\n');
    const pages = projectQuotes(project('출입', { people: [person('호두', [entry('a', long)])] }), box);
    expect(pages.length).toBeGreaterThan(1);
    expect(new Set(pages.map((page) => page.group.id)).size).toBe(1);
    expect(pages.map((page) => page.quotes[0]!.parts[0]!.text).join('\n')).toBe(long);
    // 한 쪽(590) 안에: 머리 62 + 「이번 주」 이름표 26을 빼면 27줄
    expect(pages[0]!.quotes[0]!.parts[0]!.text.split('\n').length).toBeLessThanOrEqual(27);
  });

  it('lists who can be picked, each with only the pages of their own text', () => {
    const long = Array.from({ length: 50 }, (_, index) => `일 ${index}`).join('\n');
    const people = [person('도토리', [entry('a', long)]), person('호두', [entry('b', '나')])];
    const pages = projectQuotes(project('출입', { people }), box);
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

  const summaryOf = (people: WeeklyReportCompilePersonDto[]) => summaryQuotes({ ...DATA, projects: [project('출입', { people })] }, 'dev', box);
  const lines = (count: number): string => Array.from({ length: count }, (_, index) => `일 ${index}`).join('\n');

  it('shows what the team wrote, not what the manager made of it', () => {
    const [page] = summaryQuotes(DATA, 'dev', box);
    expect(page!.title).toBe('팀원이 쓴 글');
    expect(page!.quotes[0]!.parts).toEqual([
      { kind: 'now', text: '도토리 한 일\n호두 한 일' },
      { kind: 'next', text: '호두 할 일' },
    ]);
  });

  it('names who wrote for each project on every page of it', () => {
    expect(summaryOf([person('도토리', [entry('a', '가')]), person('호두', [entry('b', '나')])])[0]!.quotes[0]!.byline).toBe('쓴 사람 · 도토리, 호두');
    const pages = summaryOf([person('도토리', [entry('a', lines(80))]), person('호두', [entry('b', '나')])]);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.map((page) => page.quotes[0]!.byline)).toEqual(pages.map(() => '쓴 사람 · 도토리, 호두'));
    expect(projectQuotes(DATA.projects[0]!, box)[0]!.quotes[0]!.byline).toBe('');
  });

  it('leaves room for the names: the more lines they take, the less text fits on a page', () => {
    const linesOnFirstPage = (authors: number): number => {
      const people = Array.from({ length: authors }, (_, index) => person(`닉네임${index}`, [entry(`e${index}`, index === 0 ? lines(80) : '')]));
      return summaryOf(people)[0]!.quotes[0]!.parts[0]!.text.split('\n').length;
    };
    expect(linesOnFirstPage(12)).toBeLessThan(linesOnFirstPage(1));
  });

  it('counts the head again when 「다음 주」 starts a page', () => {
    // 이번 주 글이 첫 쪽을 채워 다음 주 글이 둘째 쪽으로 넘어간다: 그 쪽에도 머리와 쓴 사람 줄이 그려진다.
    const pages = summaryOf([person('호두', [entry('a', lines(20), lines(40))])]);
    const onNextPages = pages.slice(1).map((page) => page.quotes[0]!.parts[0]!.text.split('\n').length);
    // 한 쪽(590) 안에: 머리 88 + 쓴 사람 33 + 「다음 주」 이름표 26 = 147을 빼면 24줄
    expect(Math.max(...onNextPages)).toBeLessThanOrEqual(24);
  });
});
