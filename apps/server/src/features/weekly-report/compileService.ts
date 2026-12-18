import type {
  WeeklyReportCompileDto,
  WeeklyReportCompileKindRequest,
  WeeklyReportCompileProjectDto,
  WeeklyReportCompileProjectRequest,
  WeeklyReportCompileSummaryRequest,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { WeeklyReportAccess } from './access.js';
import { buildCompileModel, type CompileModel } from './compileModel.js';
import type { CompileRepository } from './compileRepository.js';
import type { EntryRepository } from './entryRepository.js';
import type { WeeklyReportOptionsRepository } from './optionsRepository.js';
import { toWeekDto } from './presenter.js';
import type { WeeklyReportState, WeekState } from './state.js';
import { resolveWeek } from './week.js';

/** 주간보고서 관리자의 정리: 프로젝트마다 팀원의 글을 한 사람씩 고치고, 업무 구분별로 요약을 쓴다. 지난주의 것도 정리할 수 있다. */
export interface WeeklyReportCompileService {
  model(state: WeekState): CompileModel;
  view(manager: UserRecord, week?: string): WeeklyReportCompileDto;
  saveProject(manager: UserRecord, input: WeeklyReportCompileProjectRequest): WeeklyReportCompileDto;
  saveSummary(manager: UserRecord, input: WeeklyReportCompileSummaryRequest): WeeklyReportCompileDto;
  setKind(manager: UserRecord, input: WeeklyReportCompileKindRequest): WeeklyReportCompileDto;
}

interface Deps {
  db: Db;
  access: WeeklyReportAccess;
  entries: EntryRepository;
  options: WeeklyReportOptionsRepository;
  compile: CompileRepository;
  state: WeeklyReportState;
  clock: Clock;
}

/** 한 주의 정리를 고칠 때 건네주는 것 */
interface Edit {
  teamId: string;
  week: string;
  model: CompileModel;
}

const projectIn = (model: CompileModel, key: string): WeeklyReportCompileProjectDto => {
  const project = model.projects.find((item) => item.key === key);
  if (!project) throw new AppError('WEEKLY_REPORT_NOT_FOUND', '프로젝트를 찾을 수 없습니다. 화면을 다시 열어 주세요.');
  return project;
};

const assertKind = (model: CompileModel, kindId: string): void => {
  if (!model.kinds.some((kind) => kind.id === kindId)) {
    throw new AppError('WEEKLY_REPORT_NOT_FOUND', '업무 구분을 찾을 수 없습니다. 화면을 다시 열어 주세요.');
  }
};

export function createWeeklyReportCompileService(deps: Deps): WeeklyReportCompileService {
  const { db, access, entries, options, compile, state, clock } = deps;

  const modelOf = ({ teamId, week, members }: WeekState): CompileModel =>
    buildCompileModel({
      options: options.at(teamId, week),
      entries: entries.listByWeek(teamId, week),
      members,
      arrangements: compile.arrangements(teamId, week),
      personDrafts: compile.personDrafts(teamId, week),
      kindDrafts: compile.kindDrafts(teamId, week),
    });

  const viewOf = (teamId: string, week: string): WeeklyReportCompileDto => {
    const current = state.at(teamId, week);
    return { week: toWeekDto(current), ...modelOf(current) };
  };

  const edit = (manager: UserRecord, requested: string, write: (edit: Edit) => void): WeeklyReportCompileDto => {
    const { teamId } = access.manager(manager);
    const week = resolveWeek(clock(), requested);
    inTransaction(db, () => write({ teamId, week, model: modelOf(state.at(teamId, week)) }));
    return viewOf(teamId, week);
  };

  return {
    model: modelOf,

    view: (manager, week) => {
      const { teamId } = access.manager(manager);
      return viewOf(teamId, resolveWeek(clock(), week));
    },

    saveProject: (manager, { week: requested, key, userId, ...draft }) =>
      edit(manager, requested, ({ teamId, week, model }) => {
        if (!projectIn(model, key).people.some((person) => person.userId === userId)) {
          throw new AppError('WEEKLY_REPORT_NOT_FOUND', '그 팀원의 글을 찾을 수 없습니다. 화면을 다시 열어 주세요.');
        }
        compile.savePersonDraft(teamId, week, key, userId, draft);
      }),

    saveSummary: (manager, { week: requested, kindId, ...draft }) =>
      edit(manager, requested, ({ teamId, week, model }) => {
        assertKind(model, kindId);
        compile.saveKindDraft(teamId, week, kindId, { ...draft, issue: '' });
      }),

    setKind: (manager, { week: requested, key, kindId }) =>
      edit(manager, requested, ({ teamId, week, model }) => {
        projectIn(model, key);
        assertKind(model, kindId);
        compile.saveArrangement(teamId, week, key, { kindId });
      }),
  };
}
