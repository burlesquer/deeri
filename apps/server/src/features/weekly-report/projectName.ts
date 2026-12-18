import type { ProjectOption, WeekOptions } from './optionsRepository.js';

/** 같은 프로젝트로 볼 이름: 앞뒤 빈칸과 대소문자를 가리지 않는다. */
export const nameKeyOf = (name: string): string => name.trim().toLowerCase();

export const findByName = (options: Pick<WeekOptions, 'projects'>, name: string): ProjectOption | null =>
  options.projects.find((project) => nameKeyOf(project.name) === nameKeyOf(name)) ?? null;

/** 그 주 안에서 프로젝트를 가리키는 값. 목록의 것은 id로, 직접 입력한 것은 이름으로 가린다. */
export const projectKeyOf = (entry: { projectId: string | null; projectName: string }): string =>
  entry.projectId === null ? directKeyOf(entry.projectName) : listedKeyOf(entry.projectId);

export const listedKeyOf = (projectId: string): string => `project:${projectId}`;
export const directKeyOf = (name: string): string => `name:${nameKeyOf(name)}`;
