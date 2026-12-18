import type { CompileRepository } from './compileRepository.js';
import type { EntryRepository } from './entryRepository.js';
import type { ProjectOption } from './optionsRepository.js';
import { directKeyOf, listedKeyOf, nameKeyOf } from './projectName.js';

/** 직접 입력한 업무를, 목록에 새로 생긴 같은 이름의 프로젝트로 옮겨 적는다. */
export interface ProjectLinker {
  /** fromWeek부터의 업무와, 그 주에 정한 것·쓴 글을 함께 옮긴다. 서명은 풀리지 않는다. 트랜잭션 안에서 부른다. */
  link(teamId: string, fromWeek: string, projects: readonly Pick<ProjectOption, 'id' | 'name'>[]): void;
}

export function createProjectLinker(
  entries: Pick<EntryRepository, 'listDirectFrom' | 'linkProject'>,
  compile: Pick<CompileRepository, 'moveKey'>,
): ProjectLinker {
  return {
    link(teamId, fromWeek, projects) {
      const byName = new Map(projects.map((project) => [nameKeyOf(project.name), project]));
      const moved = entries.listDirectFrom(teamId, fromWeek).flatMap((entry) => {
        const project = byName.get(nameKeyOf(entry.projectName));
        return project ? [{ entry, project }] : [];
      });
      for (const { entry, project } of moved) entries.linkProject(entry.id, project);
      const keys = new Map(
        moved.map(({ entry, project }) => [`${entry.week} ${project.id}`, { week: entry.week, project }]),
      );
      for (const { week, project } of keys.values()) {
        compile.moveKey(teamId, week, directKeyOf(project.name), listedKeyOf(project.id));
      }
    },
  };
}
