import {
  LIMITS,
  nicknameSchema,
  passwordSchema,
  realNameSchema,
  type AccountDeleteRequest,
  type TeamDto,
  type UserDto,
} from '@deeri/shared';
import {
  leavePlan,
  WELFARE_GOES_WITH_ADMIN_NOTE,
  WELFARE_RETURNS_TO_ADMIN_NOTE,
  type LeavePlan,
} from './team-rules';
import { teamLabel } from './team-info';
import { firstError } from './validation';

// ---------- 내 정보 고치기 ----------

export const CURRENT_PASSWORD_REQUIRED_MESSAGE = '현재 비밀번호를 입력해 주세요.';
export const PASSWORD_MISMATCH_MESSAGE = '비밀번호가 서로 다릅니다.';
export const SAME_PROFILE_MESSAGE = '닉네임과 이름이 지금과 같습니다.';
export const SAME_PASSWORD_MESSAGE = '지금 비밀번호와 다른 비밀번호를 입력해 주세요.';

const currentPasswordError = (value: string): string | null =>
  value.length >= 1 && value.length <= LIMITS.passwordMax ? null : CURRENT_PASSWORD_REQUIRED_MESSAGE;

const present = <K extends string>(errors: Record<K, string | null>): Partial<Record<K, string>> =>
  Object.fromEntries(Object.entries(errors).filter(([, message]) => message !== null)) as Partial<Record<K, string>>;

/** 닉네임(팀원에게 보이는 이름)과 이름(장부 같은 문서에 쓰는 실명)은 함께 고친다. */
export interface ProfileForm {
  nickname: string;
  name: string;
}

/** 고치는 폼의 처음 값. 이름을 아직 넣지 않은 사람은 빈칸으로 시작한다. */
export const profileFormOf = (user: { nickname: string; name: string | null }): ProfileForm => ({
  nickname: user.nickname,
  name: user.name ?? '',
});

/** 닉네임·이름 변경: 통과하면 빈 객체. 둘 다 그대로면 닉네임 칸에 알린다. */
export function profileChangeErrors(
  form: ProfileForm,
  current: { nickname: string; name: string | null },
): Partial<Record<keyof ProfileForm, string>> {
  const errors = present({
    nickname: firstError(nicknameSchema, form.nickname),
    name: firstError(realNameSchema, form.name),
  });
  if (Object.keys(errors).length > 0) return errors;
  const unchanged = form.nickname.trim() === current.nickname && form.name.trim() === (current.name ?? '');
  return unchanged ? { nickname: SAME_PROFILE_MESSAGE } : {};
}

export interface PasswordChangeForm {
  currentPassword: string;
  newPassword: string;
  confirm: string;
}

export function passwordChangeErrors(form: PasswordChangeForm): Partial<Record<keyof PasswordChangeForm, string>> {
  const invalid = firstError(passwordSchema, form.newPassword);
  const same = form.newPassword === form.currentPassword ? SAME_PASSWORD_MESSAGE : null;
  return present({
    currentPassword: currentPasswordError(form.currentPassword),
    newPassword: invalid ?? same,
    confirm: form.newPassword === form.confirm ? null : PASSWORD_MISMATCH_MESSAGE,
  });
}

// ---------- 회원 탈퇴 ----------

/** 탈퇴하려면 이 낱말을 그대로 입력해야 한다. */
export const DELETE_CONFIRM_WORD = '탈퇴';

/** 탈퇴할 때 팀이 어떻게 되는지. 팀 나가기의 세 경우에, 팀이 없는 경우와 아직 모르는 경우가 더해진다. */
export type DeletePlan =
  /** 팀이 없다. */
  | { kind: 'none' }
  /** 팀이 있는데 팀원 목록을 아직 받지 못했다: 어떤 경우인지 알 때까지 탈퇴할 수 없다. */
  | { kind: 'unknown' }
  | LeavePlan;

export function deletePlan(user: UserDto, team: TeamDto | null): DeletePlan {
  if (!user.team) return { kind: 'none' };
  // 다른 팀의 목록이 남아 있으면(방금 팀이 바뀐 경우) 믿지 않는다.
  if (!team || team.id !== user.team.id) return { kind: 'unknown' };
  return leavePlan(team, user.id);
}

/**
 * 탈퇴 구역과 확인 창에 보여 줄 안내. 관리자이거나 복후비 관리자일 때만 있다.
 * 그 밖의 팀원이거나 팀이 없으면 안내 없이 버튼만 보인다(null).
 */
export function deleteNotice(plan: DeletePlan, user: UserDto): string | null {
  switch (plan.kind) {
    case 'successor':
      return plan.welfareManager
        ? `관리자입니다. 탈퇴하려면 관리자를 넘겨받을 팀원을 골라야 합니다.\n${WELFARE_GOES_WITH_ADMIN_NOTE}`
        : '관리자입니다. 탈퇴하려면 관리자를 넘겨받을 팀원을 골라야 합니다.';
    case 'dissolve':
      return `관리자입니다. 탈퇴하면 ${user.team ? teamLabel(user.team) : ''} 팀도 함께 삭제됩니다.`;
    case 'member':
      return plan.welfareManager ? `복후비 관리자입니다. 탈퇴하면 ${WELFARE_RETURNS_TO_ADMIN_NOTE}` : null;
    case 'none':
    case 'unknown':
      return null;
  }
}

export interface DeleteForm {
  currentPassword: string;
  /** 확인용으로 입력한 낱말 */
  confirmWord: string;
  successorId: string | null;
}

/**
 * 서버에 보낼 탈퇴 요청. 마지막 버튼은 이 값이 있을 때만 켜진다.
 * 비밀번호와 확인 낱말이 있어야 하고, 팀원이 있는 관리자는 넘겨받을 사람(지금 팀원 중 하나)을 골라야 한다.
 */
export function deleteRequest(plan: DeletePlan, form: DeleteForm): AccountDeleteRequest | null {
  if (plan.kind === 'unknown') return null;
  if (currentPasswordError(form.currentPassword)) return null;
  if (form.confirmWord.trim() !== DELETE_CONFIRM_WORD) return null;
  if (plan.kind !== 'successor') return { currentPassword: form.currentPassword };
  const chosen = plan.candidates.some((member) => member.id === form.successorId);
  return chosen && form.successorId
    ? { currentPassword: form.currentPassword, successorId: form.successorId }
    : null;
}
