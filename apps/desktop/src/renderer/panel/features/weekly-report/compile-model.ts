import {
  joinEntryTexts,
  type WeeklyReportCompileDto,
  type WeeklyReportCompilePersonDto,
  type WeeklyReportCompileProjectDto,
  type WeeklyReportCompileState,
  type WeeklyReportEntryDto,
} from '@deeri/shared';
import { entryStatusText } from './entry-rows';
import { LINE_HEIGHT, paginateText, wrapRows, type TextBlock, type TextBox } from './text-pages';

/** 정리 화면의 목록, 글, 쪽. (순수 계산) 1) 프로젝트마다 팀원의 글을 한 사람씩 고치고 2) 업무 구분별로 요약을 쓴다. */
type Project = WeeklyReportCompileProjectDto;
type Person = WeeklyReportCompilePersonDto;
export type CompileTab = 'project' | 'kind';
/** 지금 정리하는 것: 프로젝트의 key와 그 안의 한 사람, 또는 업무 구분의 id */
export interface CompileTarget {
  tab: CompileTab;
  id: string;
  /** 프로젝트별 정리에서 고치고 있는 사람의 userId. 통합 정리에서는 null */
  person: string | null;
}

export const sameTarget = (a: CompileTarget, b: CompileTarget): boolean => a.tab === b.tab && a.id === b.id && a.person === b.person;

/** 그 프로젝트를 열 때 먼저 볼 사람: 아직 정리하지 않은 첫 사람, 모두 정리했으면 첫 사람 */
export const firstPerson = (project: Pick<Project, 'people'>): string | null =>
  (project.people.find((person) => person.state !== 'done') ?? project.people[0])?.userId ?? null;

/** 목록에 있는 자리로 맞춘다: 사라진 항목은 그 탭의 첫 항목으로, 사람을 정하지 않았으면 먼저 볼 사람으로. */
export function resolveTarget(data: WeeklyReportCompileDto, wanted: CompileTarget): CompileTarget {
  const items = navOf(data, wanted.tab);
  const id = items.some((item) => item.id === wanted.id) ? wanted.id : (items[0]?.id ?? '');
  if (wanted.tab === 'kind') return { tab: 'kind', id, person: null };
  const project = data.projects.find((item) => item.key === id);
  const kept = id === wanted.id && project?.people.some((person) => person.userId === wanted.person);
  return { tab: 'project', id, person: kept ? wanted.person : project ? firstPerson(project) : null };
}

/** 업무 구분을 정하지 않은 프로젝트를 모아 보여 주는 자리 */
export const UNDECIDED = 'undecided';
export const UNDECIDED_LABEL = '구분 미정';

/** 그 구분에 들어온 프로젝트들 */
export const projectsIn = (data: WeeklyReportCompileDto, kindId: string): readonly Project[] =>
  data.projects.filter((project) => (project.kindId ?? UNDECIDED) === kindId);

// ---------- 왼쪽 목록 ----------

export interface NavItem {
  id: string;
  name: string;
  meta: string;
}

const STATE_LABELS: Readonly<Record<WeeklyReportCompileState, string>> = { todo: '', done: '정리함', stale: '글이 바뀜' };
const joined = (parts: readonly string[]): string => parts.filter((part) => part !== '').join(' · ');

/** 예: 「6명 중 1명 정리」, 모두 정리하면 「6명 · 정리함」 */
function projectMeta(project: Project): string {
  const total = project.people.length;
  if (project.state === 'done') return joined([`${total}명`, STATE_LABELS.done]);
  const done = project.people.filter((person) => person.state === 'done').length;
  return joined([`${total}명 중 ${done}명 정리`, STATE_LABELS[project.state] || (project.direct ? '직접 입력' : '')]);
}

export const projectNav = (data: WeeklyReportCompileDto): readonly NavItem[] =>
  data.projects.map((project) => ({ id: project.key, name: project.name, meta: projectMeta(project) }));

export function kindNav(data: WeeklyReportCompileDto): readonly NavItem[] {
  const kinds = data.kinds.map(({ id, name }) => {
    const state = data.summaries.find((summary) => summary.kindId === id)?.state ?? 'todo';
    const count = projectsIn(data, id).length;
    return { id, name, meta: joined([`프로젝트 ${count}개`, count === 0 ? '' : STATE_LABELS[state]]) };
  });
  const undecided = projectsIn(data, UNDECIDED).length;
  // 구분을 정해야 그 구분의 요약에 들어가므로, 정할 것이 있으면 맨 위에 둔다.
  return undecided === 0 ? kinds : [{ id: UNDECIDED, name: UNDECIDED_LABEL, meta: `프로젝트 ${undecided}개` }, ...kinds];
}

export const navOf = (data: WeeklyReportCompileDto, tab: CompileTab): readonly NavItem[] =>
  tab === 'project' ? projectNav(data) : kindNav(data);

export function tabProgress(data: WeeklyReportCompileDto, tab: CompileTab): string {
  const items =
    tab === 'project' ? data.projects : data.summaries.filter((summary) => summary.projectKeys.length > 0);
  const done = items.filter((item) => item.state === 'done').length;
  return `${tab === 'project' ? '프로젝트별' : '통합'} ${items.length}개 중 ${done}개 정리함`;
}

// ---------- 앞뒤로 옮기기 ----------

/** 프로젝트마다 사람을 하나씩 지난다. 프로젝트가 하나도 없는 구분은 정리할 것이 없으므로 건너뛴다. */
const allTargets = (data: WeeklyReportCompileDto): readonly CompileTarget[] => [
  ...data.projects.flatMap((project) =>
    project.people.map((person): CompileTarget => ({ tab: 'project', id: project.key, person: person.userId })),
  ),
  ...kindNav(data)
    .filter(({ id }) => projectsIn(data, id).length > 0)
    .map(({ id }): CompileTarget => ({ tab: 'kind', id, person: null })),
];

function shifted(data: WeeklyReportCompileDto, target: CompileTarget, step: -1 | 1): CompileTarget | null {
  const targets = allTargets(data);
  const index = targets.findIndex((item) => sameTarget(item, target));
  return index < 0 ? null : (targets[index + step] ?? null);
}

/** 한 프로젝트의 사람을 모두 지나면 다음 프로젝트로, 프로젝트를 모두 지나면 업무 구분으로 넘어간다. 끝이면 null */
export const nextTarget = (data: WeeklyReportCompileDto, target: CompileTarget): CompileTarget | null => shifted(data, target, 1);
export const previousTarget = (data: WeeklyReportCompileDto, target: CompileTarget): CompileTarget | null => shifted(data, target, -1);

// ---------- 관리자가 쓰는 글 ----------

/** 통합 요약에는 특이사항이 없다(빈 글자). */
export interface CompileText {
  now: string;
  next: string;
  issue: string;
}

/** 아직 고치지 않았으면 그 사람이 쓴 글에서 시작한다. */
export const personBase = (person: Pick<Person, 'draft' | 'entries'>): CompileText => person.draft ?? joinEntryTexts(person.entries);

/** 통합 요약은 빈칸에서 시작한다: 가운데의 팀원이 쓴 글을 보고 관리자가 직접 쓴다. */
export function summaryBase(data: WeeklyReportCompileDto, kindId: string): CompileText {
  const draft = data.summaries.find((summary) => summary.kindId === kindId)?.draft;
  return { now: draft?.now ?? '', next: draft?.next ?? '', issue: '' };
}

export const isEdited = (base: CompileText, current: CompileText): boolean =>
  base.now !== current.now || base.next !== current.next || base.issue !== current.issue;

// ---------- 가운데: 바탕이 되는 글 ----------

export interface QuotePart {
  kind: 'now' | 'next';
  text: string;
}
export interface Quote {
  id: string;
  title: string;
  info: string;
  /** 글 위에 적는 한 줄(통합 정리: 쓴 사람). 없으면 빈 글자 */
  byline: string;
  parts: readonly QuotePart[];
}
/** 쪽들을 묶는 것: 프로젝트별 정리에서는 글쓴이, 통합 정리에서는 프로젝트. 가운데 위의 고르는 칸에 이름이 나온다. */
export interface QuoteGroup {
  id: string;
  name: string;
}
export interface QuotePage {
  title: string;
  group: QuoteGroup;
  /** 통합 정리에서 이 쪽이 보여 주는 프로젝트. 프로젝트별 정리에서는 null */
  projectKey: string | null;
  quotes: readonly Quote[];
}

/** 고르는 칸의 항목: 묶음마다 그 글의 쪽들. 쪽 넘김은 고른 묶음 안에서만 한다. */
export const quoteGroups = (pages: readonly QuotePage[]): readonly (QuoteGroup & { pages: readonly QuotePage[] })[] =>
  pages.flatMap(({ group }, index) =>
    pages.findIndex((page) => page.group.id === group.id) === index
      ? [{ ...group, pages: pages.filter((page) => page.group.id === group.id) }]
      : [],
  );

/** 글 상자의 높이 가운데 글 말고 차지하는 것 (weekly-report.css의 .weekly-quote와 맞춘다) */
const QUOTE_HEAD = 62;
/** 구분 드롭다운이 들어가 머리가 높은 글 상자 (통합 정리) */
const TALL_QUOTE_HEAD = 88;
/** 「이번 주」「다음 주」 이름표와 그 아래 여백 (.weekly-quote-label) */
const PART_LABEL = 26;
/** 「이번 주」와 「다음 주」 사이의 여백과 실선 */
const PART_GAP = 21;
/** 쓴 사람 줄 아래의 여백과 점선 (.weekly-quote-byline) */
const BYLINE_GAP = 15;

interface QuoteSource {
  id: string;
  title: string;
  info: string;
  byline: string;
  now: string;
  next: string;
}

/** 글 상자들을 쪽으로 나눈다. 한 상자가 길면 「이번 주」와 「다음 주」를 따로, 더 길면 그 안에서도 나눈다. */
function quotePages(sources: readonly QuoteSource[], box: TextBox, head: number = QUOTE_HEAD): readonly (readonly Quote[])[] {
  const keyOf = (index: number, kind: QuotePart['kind']): string => `${kind}:${index}`;
  const blocks = sources.flatMap((source, index): TextBlock[] => [
    { key: keyOf(index, 'now'), text: source.now, overhead: head + PART_LABEL },
    {
      key: keyOf(index, 'next'),
      text: source.next,
      overhead: source.now.trim() === '' ? head + PART_LABEL : PART_GAP + PART_LABEL,
      // 「다음 주」가 쪽을 시작하면 그 쪽에도 글 상자의 머리가 그려진다. 앞에 「이번 주」가 없으니 사이 선은 없다.
      freshOverhead: head + PART_LABEL,
    },
  ]);
  return paginateText(blocks, box).map((page) =>
    sources.flatMap((source, index) => {
      const parts = page.flatMap((part): QuotePart[] => {
        if (part.key === keyOf(index, 'now')) return [{ kind: 'now', text: part.text }];
        return part.key === keyOf(index, 'next') ? [{ kind: 'next', text: part.text }] : [];
      });
      return parts.length === 0 ? [] : [{ id: source.id, title: source.title, info: source.info, byline: source.byline, parts }];
    }),
  );
}

const entryQuote = (entry: WeeklyReportEntryDto): QuoteSource => ({
  id: entry.id,
  title: entry.projectName,
  info: entryStatusText(entry),
  byline: '',
  now: entry.now,
  next: entry.next,
});

const TEAM_TEXT_TITLE = '팀원이 쓴 글';

/** 고르는 칸의 이름: 정리한 사람과 글이 바뀐 사람을 알아볼 수 있게 적는다. */
const personLabel = (person: Pick<Person, 'nickname' | 'state'>): string => joined([person.nickname, STATE_LABELS[person.state]]);

/** 프로젝트별 정리: 사람마다 따로 쪽을 센다. 한 사람의 글이 한 쪽보다 길면 그 사람의 다음 쪽으로 이어진다. 관리자가 고쳐도 여기는 팀원이 쓴 그대로다. */
export const projectQuotes = (project: Pick<Project, 'people'>, box: TextBox): readonly QuotePage[] =>
  project.people.flatMap((person) => {
    const group = { id: person.userId, name: personLabel(person) };
    return quotePages(person.entries.map(entryQuote), box).map((quotes) => ({ title: TEAM_TEXT_TITLE, group, projectKey: null, quotes }));
  });

const bylineOf = (project: Pick<Project, 'people'>): string => `쓴 사람 · ${project.people.map((person) => person.nickname).join(', ')}`;

/** 통합 정리: 프로젝트마다 따로 쪽을 센다. 팀원이 쓴 글을 사람 순서대로 이은 것(관리자가 고친 글이 아니다)과 쓴 사람을 보여 준다. */
export const summaryQuotes = (data: WeeklyReportCompileDto, kindId: string, box: TextBox): readonly QuotePage[] =>
  projectsIn(data, kindId).flatMap((project) => {
    const byline = bylineOf(project);
    const written = joinEntryTexts(project.people.flatMap((person) => person.entries));
    const source = { id: project.key, title: project.name, info: '', byline, now: written.now, next: written.next };
    // 쓴 사람이 많으면 줄이 접힌다: 접힌 줄만큼 글이 들어갈 자리가 줄어든다.
    const head = TALL_QUOTE_HEAD + wrapRows(byline, box.width).length * LINE_HEIGHT + BYLINE_GAP;
    const group = { id: project.key, name: project.name };
    return quotePages([source], box, head).map((quotes) => ({ title: TEAM_TEXT_TITLE, group, projectKey: project.key, quotes }));
  });
