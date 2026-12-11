import { teamCreateSchema, type TeamCreateRequest } from '@deeri/shared';
import { fieldErrors } from './validation';

/**
 * 팀을 부르는 이름: 부서명이 있으면 `부서명 · 팀명`, 없으면(부서명을 받기 전에 만든 팀) 팀명만.
 * 장부 파일 이름에는 쓰지 않는다(거기에는 팀명만 들어간다).
 */
export function teamLabel(team: { department: string; name: string }): string {
  const department = team.department.trim();
  return department ? `${department} · ${team.name}` : team.name;
}

/** 팀원을 부르는 이름: 실명이 있으면 `닉네임 (이름)`, 없으면 닉네임만 */
export function memberLabel(member: { nickname: string; name: string | null }): string {
  const name = member.name?.trim();
  return name ? `${member.nickname} (${name})` : member.nickname;
}

/** 부서명을 받기 전에 만든 팀의 관리자에게 보여 주는 안내 */
export const DEPARTMENT_MISSING_NOTICE = '부서명을 입력해 주세요.';

/** 관리자가 부서명을 채워야 하는 팀인지 */
export const needsDepartment = (team: { department: string }, isAdmin: boolean): boolean =>
  isAdmin && team.department.trim() === '';

/** 내 정보에 이름이 아직 없는 사람에게 보여 주는 안내 */
export const NAME_MISSING_NOTICE = '이름을 입력해 주세요. 복리후생비 장부 같은 문서에 쓰입니다.';

// ---------- 팀 만들기 / 팀 정보 고치기 ----------

export interface TeamInfoForm {
  department: string;
  name: string;
}

export const EMPTY_TEAM_INFO: TeamInfoForm = { department: '', name: '' };

export type TeamInfoErrors = Partial<Record<keyof TeamInfoForm, string>>;

export const TEAM_INFO_UNCHANGED_MESSAGE = '바뀐 내용이 없습니다.';

/** 부서명과 팀명 검증. 만들 때와 고칠 때의 규칙이 같다(teamCreateSchema와 teamUpdateSchema는 같은 모양). */
export function teamInfoErrors(form: TeamInfoForm): TeamInfoErrors {
  const errors = fieldErrors(teamCreateSchema, form);
  return {
    ...(errors.department ? { department: errors.department } : {}),
    ...(errors.name ? { name: errors.name } : {}),
  };
}

/** 서버에 보낼 값(앞뒤 공백을 뗀다). 검증을 통과하지 못하면 null */
export function teamInfoRequest(form: TeamInfoForm): TeamCreateRequest | null {
  const parsed = teamCreateSchema.safeParse(form);
  return parsed.success ? parsed.data : null;
}

/** 고치는 폼에서, 지금 값과 똑같은지 */
export function isTeamInfoUnchanged(form: TeamInfoForm, current: TeamInfoForm): boolean {
  return form.department.trim() === current.department.trim() && form.name.trim() === current.name.trim();
}
