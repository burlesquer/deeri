import {
  weeklyReportEntrySchema,
  type WeeklyReportEntryDto,
  type WeeklyReportEntryRequest,
  type WeeklyReportEntryStatus,
  type WeeklyReportProjectDto,
} from '@deeri/shared';
import type { SelectOption } from '../../../shared/ui/select-options';
import { DIRECT_LABEL } from './entry-rows';

/** 업무 편집 폼의 처음 값과 검증. (순수 계산) 규칙은 서버와 같은 공유 스키마를 쓴다. */
export interface EntryFormValues {
  /** 고른 프로젝트의 id. 직접 입력이면 DIRECT_PROJECT, 아직 고르지 않았으면 빈 글자 */
  projectId: string;
  projectName: string;
  now: string;
  next: string;
  status: WeeklyReportEntryStatus;
  /** 숫자만. 비우면 적지 않는다. */
  progress: string;
  issue: string;
}

/** 프로젝트 드롭다운에서 「직접 입력」의 값. 서버가 만드는 id(UUID)와 겹치지 않는다. */
export const DIRECT_PROJECT = 'direct';
export const PROJECT_REQUIRED_MESSAGE = '프로젝트를 골라 주세요.';
const PROGRESS_MAX = 100;

const ERROR_FIELDS = ['projectName', 'now', 'next', 'progress', 'issue'] as const;
type ErrorField = (typeof ERROR_FIELDS)[number] | 'projectId';
export type EntryFormErrors = Partial<Record<ErrorField, string>>;
export type EntryFormResult = { ok: true; data: WeeklyReportEntryRequest } | { ok: false; errors: EntryFormErrors };

/** 한 주에 같은 프로젝트는 한 번만 적는다: 이미 적은 프로젝트는 고를 것에서 뺀다. 고치고 있는 업무(editing)의 프로젝트는 남긴다. */
export function unwrittenProjects(
  projects: readonly WeeklyReportProjectDto[],
  entries: readonly WeeklyReportEntryDto[],
  editing: WeeklyReportEntryDto | null,
): readonly WeeklyReportProjectDto[] {
  const written = new Set(entries.filter((entry) => entry.id !== editing?.id).map((entry) => entry.projectId));
  return projects.filter((project) => !written.has(project.id));
}

export const projectChoices = (projects: readonly WeeklyReportProjectDto[]): readonly SelectOption[] => [
  ...projects.map(({ id, name }) => ({ value: id, label: name })),
  { value: DIRECT_PROJECT, label: DIRECT_LABEL },
];

/** 목록에서 빠진 프로젝트의 업무는 그 이름을 직접 입력한 것으로 연다: 서버는 목록에 있는 것만 받는다. */
export function initialEntryForm(entry: WeeklyReportEntryDto | null, projects: readonly WeeklyReportProjectDto[]): EntryFormValues {
  if (!entry) {
    return {
      projectId: projects.length === 0 ? DIRECT_PROJECT : '',
      projectName: '',
      now: '',
      next: '',
      status: 'doing',
      progress: '',
      issue: '',
    };
  }
  const listed = projects.some((project) => project.id === entry.projectId);
  return {
    projectId: listed && entry.projectId !== null ? entry.projectId : DIRECT_PROJECT,
    projectName: listed ? '' : entry.projectName,
    now: entry.now,
    next: entry.next,
    status: entry.status,
    progress: entry.progress === null ? '' : String(entry.progress),
    issue: entry.issue,
  };
}

/** 진행률 칸: 숫자만 남기고 100을 넘지 않게 한다. */
export function cleanProgressInput(text: string): string {
  const digits = text.replace(/\D/g, '');
  return digits === '' ? '' : String(Math.min(Number(digits), PROGRESS_MAX));
}

const isErrorField = (name: unknown): name is (typeof ERROR_FIELDS)[number] =>
  (ERROR_FIELDS as readonly unknown[]).includes(name);

export function validateEntryForm(values: EntryFormValues): EntryFormResult {
  const direct = values.projectId === DIRECT_PROJECT;
  const parsed = weeklyReportEntrySchema.safeParse({
    // 고르지 않은 것은 아래에서 따로 말한다: 이름을 입력하라는 말이 함께 나오지 않게 한다.
    projectId: direct ? null : values.projectId || DIRECT_PROJECT,
    projectName: direct ? values.projectName : '',
    now: values.now,
    next: values.next,
    status: values.status,
    progress: values.progress === '' ? null : Number(values.progress),
    issue: values.issue,
  });
  const found = (parsed.success ? [] : parsed.error.issues).reduce<EntryFormErrors>((errors, issue) => {
    const field = issue.path[0];
    return isErrorField(field) && !errors[field] ? { ...errors, [field]: issue.message } : errors;
  }, {});
  const errors: EntryFormErrors = values.projectId === '' ? { ...found, projectId: PROJECT_REQUIRED_MESSAGE } : found;
  return parsed.success && Object.keys(errors).length === 0 ? { ok: true, data: parsed.data } : { ok: false, errors };
}
