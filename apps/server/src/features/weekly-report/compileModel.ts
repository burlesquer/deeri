import type {
  WeeklyReportCompileDto,
  WeeklyReportCompilePersonDto,
  WeeklyReportCompileProjectDto,
  WeeklyReportCompileState,
  WeeklyReportCompileSummaryDto,
  WeeklyReportTeamDto,
} from '@deeri/shared';
import { sha256 } from '../../lib/crypto.js';
import type { UserRecord } from '../auth/userRepository.js';
import { personKeyOf, type Arrangement, type DraftRecord } from './compileRepository.js';
import type { EntryRecord } from './entryRepository.js';
import type { WeekOptions } from './optionsRepository.js';
import { personNameOf, toEntryDto } from './presenter.js';
import { listedKeyOf, projectKeyOf } from './projectName.js';

/** 정리 화면과 최종 엑셀의 바탕. 저장한 것(업무, 정한 것, 쓴 글)에서 매번 계산한다. (순수 계산) */
export type CompileModel = Pick<WeeklyReportCompileDto, 'kinds' | 'projects' | 'summaries'>;

export interface CompileInput {
  options: WeekOptions;
  entries: readonly EntryRecord[];
  /** 보이는 순서대로의 팀원 */
  members: readonly UserRecord[];
  arrangements: ReadonlyMap<string, Arrangement>;
  /** 열쇠는 personKeyOf */
  personDrafts: ReadonlyMap<string, DraftRecord>;
  kindDrafts: ReadonlyMap<string, DraftRecord>;
}

interface ProjectGroup {
  key: string;
  name: string;
  direct: boolean;
  defaultKindId: string | null;
  entries: readonly EntryRecord[];
}

const hash = (value: unknown): string => sha256(JSON.stringify(value));

function stateOf(draft: DraftRecord | undefined, source: string): WeeklyReportCompileState {
  if (!draft?.done) return 'todo';
  return draft.source === source ? 'done' : 'stale';
}

/** 업무가 있는 프로젝트: 목록 순서, 그다음 목록에 없는 것을 적은 순서대로 */
function groupEntries(options: WeekOptions, entries: readonly EntryRecord[]): ProjectGroup[] {
  const byKey = new Map<string, EntryRecord[]>();
  for (const entry of entries) {
    const key = projectKeyOf(entry);
    byKey.set(key, [...(byKey.get(key) ?? []), entry]);
  }
  const listed = new Map(options.projects.map((project) => [listedKeyOf(project.id), project]));
  const toGroup = (key: string, own: readonly EntryRecord[]): ProjectGroup => ({
    key,
    name: listed.get(key)?.name ?? own[0]?.projectName ?? '',
    direct: own[0]?.projectId === null,
    defaultKindId: listed.get(key)?.kindId ?? null,
    entries: own,
  });
  const onList = [...listed.keys()].flatMap((key) => {
    const own = byKey.get(key);
    return own ? [toGroup(key, own)] : [];
  });
  const others = [...byKey].filter(([key]) => !listed.has(key)).map(([key, own]) => toGroup(key, own));
  // 목록에서 빠진 프로젝트가 직접 입력한 것보다 앞이다.
  return [...onList, ...others.filter((group) => !group.direct), ...others.filter((group) => group.direct)];
}

/** 관리자가 보고 고치는 글의 지문. 상태나 진행률만 바뀐 것은 글이 바뀐 것으로 치지 않는다. */
const entriesSource = (entries: readonly EntryRecord[]): string => hash(entries.map(({ now, next, issue }) => [now, next, issue]));

/** 그 프로젝트에 업무를 적은 사람들, 보이는 순서대로. 한 사람 안에서는 적은 순서다. */
function peopleOf(
  group: ProjectGroup,
  members: readonly UserRecord[],
  drafts: ReadonlyMap<string, DraftRecord>,
): WeeklyReportCompilePersonDto[] {
  return members.flatMap((member) => {
    const own = group.entries.filter((entry) => entry.userId === member.id);
    if (own.length === 0) return [];
    const draft = drafts.get(personKeyOf(group.key, member.id));
    const source = entriesSource(own);
    return [
      {
        userId: member.id,
        nickname: member.nickname,
        personName: personNameOf(member),
        entries: own.map(toEntryDto),
        draft: draft ? { now: draft.now, next: draft.next, issue: draft.issue } : null,
        state: stateOf(draft, source),
        source,
      },
    ];
  });
}

function projectStateOf(people: readonly Pick<WeeklyReportCompilePersonDto, 'state'>[]): WeeklyReportCompileState {
  if (people.some((person) => person.state === 'stale')) return 'stale';
  return people.every((person) => person.state === 'done') ? 'done' : 'todo';
}

function summaryOf(
  kindId: string,
  projects: readonly WeeklyReportCompileProjectDto[],
  draft: DraftRecord | undefined,
): WeeklyReportCompileSummaryDto {
  const inKind = projects.filter((project) => project.kindId === kindId);
  // 통합 요약은 팀원이 쓴 글을 보고 쓴다. 관리자가 사람별로 고친 글은 바탕이 아니다.
  const source = hash(inKind.map(({ name, people }) => [name, people.map((person) => [person.userId, person.source])]));
  return {
    kindId,
    projectKeys: inKind.map((project) => project.key),
    draft: draft ? { now: draft.now, next: draft.next } : null,
    state: stateOf(draft, source),
    source,
  };
}

export function buildCompileModel(input: CompileInput): CompileModel {
  const { options, entries, members, arrangements, personDrafts, kindDrafts } = input;
  const groups = groupEntries(options, entries);
  const kindIds = new Set(options.kinds.map((kind) => kind.id));
  const kindIdOf = (group: ProjectGroup): string | null => {
    const chosen = arrangements.get(group.key)?.kindId ?? group.defaultKindId;
    return chosen !== null && kindIds.has(chosen) ? chosen : null;
  };

  // 보이는 팀원 가운데 적은 사람이 없는 프로젝트는 정리할 글이 없으므로 뺀다.
  const projects = groups.flatMap((group): WeeklyReportCompileProjectDto[] => {
    const people = peopleOf(group, members, personDrafts);
    if (people.length === 0) return [];
    return [{ key: group.key, name: group.name, direct: group.direct, kindId: kindIdOf(group), people, state: projectStateOf(people) }];
  });

  return {
    kinds: options.kinds.map(({ id, name }) => ({ id, name })),
    projects,
    summaries: options.kinds.map((kind) => summaryOf(kind.id, projects, kindDrafts.get(kind.id))),
  };
}

/** 프로젝트가 하나라도 들어온 구분 */
export const isUsed = (summary: Pick<WeeklyReportCompileSummaryDto, 'projectKeys'>): boolean => summary.projectKeys.length > 0;

export function compileProgress(model: CompileModel): WeeklyReportTeamDto['compile'] {
  const used = model.summaries.filter(isUsed);
  const progress = (items: readonly { state: WeeklyReportCompileState }[]) => ({
    total: items.length,
    done: items.filter((item) => item.state === 'done').length,
  });
  return {
    projects: progress(model.projects),
    kinds: progress(used),
    undecided: model.projects.filter((project) => project.kindId === null).length,
  };
}

export const isCompiled = ({ projects, kinds, undecided }: WeeklyReportTeamDto['compile']): boolean =>
  projects.done === projects.total && kinds.done === kinds.total && undecided === 0;
