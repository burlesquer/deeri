import { randomUUID } from 'node:crypto';
import {
  type WeeklyReportKindsRequest,
  type WeeklyReportOptionsDto,
  type WeeklyReportProjectsRequest,
} from '@deeri/shared';
import { inTransaction, type Db } from '../../db/connection.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { UserRecord } from '../auth/userRepository.js';
import type { WeeklyReportAccess } from './access.js';
import type { EntryRepository } from './entryRepository.js';
import type { KindOption, ProjectOption, WeeklyReportOptionsRepository } from './optionsRepository.js';
import type { ProjectLinker } from './projectLinker.js';
import { nameKeyOf } from './projectName.js';
import { currentWeek, previousWeekOf } from './week.js';

/** 주간보고서 관리자의 설정: 프로젝트·업무 구분 목록. 고치면 이번 주부터 쓴다. */
export interface WeeklyReportOptionsService {
  options(manager: UserRecord): WeeklyReportOptionsDto;
  saveProjects(manager: UserRecord, input: WeeklyReportProjectsRequest): WeeklyReportOptionsDto;
  saveKinds(manager: UserRecord, input: WeeklyReportKindsRequest): WeeklyReportOptionsDto;
}

interface Deps {
  db: Db;
  access: WeeklyReportAccess;
  entries: Pick<EntryRepository, 'renameProject'>;
  options: WeeklyReportOptionsRepository;
  linker: ProjectLinker;
  clock: Clock;
}

/** 보낸 id는 지금 목록에 있는 것이어야 하고 한 번씩만 나와야 한다. */
function assertKnownIds(sent: readonly { id: string | null }[], current: readonly { id: string }[]): void {
  const ids = sent.flatMap((item) => (item.id === null ? [] : [item.id]));
  const known = new Set(current.map((item) => item.id));
  if (new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
    throw new AppError('VALIDATION', '목록이 바뀌었습니다. 화면을 다시 열어 주세요.');
  }
}

export function createWeeklyReportOptionsService(deps: Deps): WeeklyReportOptionsService {
  const { db, access, entries, options, linker, clock } = deps;

  /** 지난주를 아직 정리하고 있을 수 있다: 새로 만든 구분은 지난주에서도 고를 수 있게 한다. */
  const offerToLastWeek = (teamId: string, week: string, added: readonly KindOption[]): void => {
    const last = previousWeekOf(week);
    const before = options.at(teamId, last);
    const names = new Set(before.kinds.map((kind) => nameKeyOf(kind.name)));
    const fresh = added.filter((kind) => !names.has(nameKeyOf(kind.name)));
    if (fresh.length > 0) options.save(teamId, last, { ...before, kinds: [...before.kinds, ...fresh] });
  };

  return {
    options: (manager) => options.at(access.manager(manager).teamId, currentWeek(clock())),

    saveProjects(manager, input) {
      const { teamId } = access.manager(manager);
      const week = currentWeek(clock());
      return inTransaction(db, () => {
        const before = options.at(teamId, week);
        assertKnownIds(input.projects, before.projects);
        if (input.projects.some(({ kindId }) => kindId !== null && !before.kinds.some((kind) => kind.id === kindId))) {
          throw new AppError('VALIDATION', '업무 구분을 다시 골라 주세요.');
        }
        const projects = input.projects.map(({ id, name, kindId }): ProjectOption => ({ id: id ?? randomUUID(), name, kindId }));
        options.save(teamId, week, { ...before, projects });
        for (const project of projects) {
          const old = before.projects.find((item) => item.id === project.id);
          if (old && old.name !== project.name) entries.renameProject(teamId, week, project);
        }
        linker.link(teamId, week, projects);
        return options.at(teamId, week);
      });
    },

    saveKinds(manager, input) {
      const { teamId } = access.manager(manager);
      const week = currentWeek(clock());
      return inTransaction(db, () => {
        const before = options.at(teamId, week);
        assertKnownIds(input.kinds, before.kinds);
        const kinds = input.kinds.map(({ id, name }): KindOption => ({ id: id ?? randomUUID(), name }));
        const kept = new Set(kinds.map((kind) => kind.id));
        const projects = before.projects.map((project) =>
          project.kindId !== null && kept.has(project.kindId) ? project : { ...project, kindId: null },
        );
        const known = new Set(before.kinds.map((kind) => kind.id));
        offerToLastWeek(teamId, week, kinds.filter((kind) => !known.has(kind.id)));
        options.save(teamId, week, { projects, kinds });
        return options.at(teamId, week);
      });
    },
  };
}
