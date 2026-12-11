import {
  DEFAULT_CHARACTER,
  loginIdSchema,
  nicknameSchema,
  passwordSchema,
  realNameSchema,
  type Character,
} from '@deeri/shared';
import type { SignupInput } from '../../../../common/payloads';
import { firstError } from '../../../../common/validation';

export const SIGNUP_STEPS = ['verify', 'credentials', 'character'] as const;
export type SignupStep = (typeof SIGNUP_STEPS)[number];

export const SIGNUP_STEP_LABELS: Readonly<Record<SignupStep, string>> = {
  verify: 'Slack 인증',
  credentials: '계정 정보',
  character: '캐릭터 고르기',
};

export type SignupField = 'slackId' | 'loginId' | 'nickname' | 'name' | 'password' | 'passwordConfirm';

/** 아이디 중복 확인 결과. 어떤 아이디를 확인했는지 함께 기억해, 아이디를 고치면 결과가 무효가 되게 한다. */
export type IdCheck =
  | { status: 'unchecked' }
  | { status: 'available'; loginId: string }
  | { status: 'taken'; loginId: string };

/** 닉네임과 이름이 어디에 쓰이는지. 두 칸이 나란히 있어 짧게 쓴다. */
export const NICKNAME_HINT = '팀원에게 보이는 이름';
export const REAL_NAME_HINT = '실명';

export const ID_AVAILABLE_MESSAGE = '사용할 수 있는 아이디입니다.';
export const ID_TAKEN_MESSAGE = '이미 사용 중인 아이디입니다.';

export interface SignupState {
  step: SignupStep;
  slackId: string;
  /** 슬랙 인증을 마쳤는지. 인증 전에는 뒤 단계로 갈 수 없다. */
  verified: boolean;
  loginId: string;
  idCheck: IdCheck;
  /** 팀원에게 보이는 이름 */
  nickname: string;
  /** 실명: 복리후생비 장부 같은 문서에 쓴다. */
  name: string;
  password: string;
  passwordConfirm: string;
  character: Character;
}

export type SignupAction =
  | { type: 'fieldChanged'; field: SignupField; value: string }
  | { type: 'idChecked'; loginId: string; available: boolean }
  /** 가입 요청이 LOGIN_ID_TAKEN으로 거절됐다: 확인한 뒤 그사이 다른 사람이 가져갔다. */
  | { type: 'idTakenAtSignup' }
  | { type: 'verified' }
  | { type: 'verificationLost' }
  | { type: 'characterChanged'; character: Character }
  | { type: 'next' }
  | { type: 'back' };

export const initialSignupState: SignupState = {
  step: 'verify',
  slackId: '',
  verified: false,
  loginId: '',
  idCheck: { status: 'unchecked' },
  nickname: '',
  name: '',
  password: '',
  passwordConfirm: '',
  character: DEFAULT_CHARACTER,
};

const PASSWORD_MISMATCH_MESSAGE = '비밀번호가 서로 다릅니다.';

export type CredentialErrors = Partial<Record<Exclude<SignupField, 'slackId'>, string>>;

/** 지금 입력된 아이디에 대한 확인 결과. 확인한 뒤 아이디를 고쳤으면 unchecked. */
export function idCheckStatus(state: SignupState): IdCheck['status'] {
  const { idCheck } = state;
  if (idCheck.status === 'unchecked') return 'unchecked';
  return idCheck.loginId === state.loginId.trim() ? idCheck.status : 'unchecked';
}

/** 중복 확인을 요청할 아이디. 형식이 맞지 않으면 서버에 묻지 않는다(null). */
export function loginIdToCheck(state: SignupState): string | null {
  return firstError(loginIdSchema, state.loginId) === null ? state.loginId.trim() : null;
}

/** 2단계(계정 정보) 입력값 검증. 메시지는 공유 스키마의 한국어 문구를 그대로 쓴다. */
export function credentialErrors(state: SignupState): CredentialErrors {
  const loginId = firstError(loginIdSchema, state.loginId) ?? (idCheckStatus(state) === 'taken' ? ID_TAKEN_MESSAGE : null);
  const nickname = firstError(nicknameSchema, state.nickname);
  const name = firstError(realNameSchema, state.name);
  const password = firstError(passwordSchema, state.password);
  const passwordConfirm = state.password === state.passwordConfirm ? null : PASSWORD_MISMATCH_MESSAGE;
  return {
    ...(loginId ? { loginId } : {}),
    ...(nickname ? { nickname } : {}),
    ...(name ? { name } : {}),
    ...(password ? { password } : {}),
    ...(passwordConfirm ? { passwordConfirm } : {}),
  };
}

/** 현재 단계에서 다음으로 넘어갈 수 있는지 */
export function canAdvance(state: SignupState): boolean {
  switch (state.step) {
    case 'verify':
      return state.verified;
    case 'credentials':
      return (
        state.verified && idCheckStatus(state) === 'available' && Object.keys(credentialErrors(state)).length === 0
      );
    case 'character':
      return false;
  }
}

function shift(state: SignupState, offset: 1 | -1): SignupState {
  const next = SIGNUP_STEPS[SIGNUP_STEPS.indexOf(state.step) + offset];
  return next ? { ...state, step: next } : state;
}

function changeField(state: SignupState, field: SignupField, value: string): SignupState {
  // 아이디를 고치면 앞서 한 중복 확인은 무효다.
  if (field === 'loginId') return { ...state, loginId: value, idCheck: { status: 'unchecked' } };
  if (field !== 'slackId') return { ...state, [field]: value };
  // 인증한 뒤 슬랙 아이디를 바꾸면 다시 인증해야 한다.
  return { ...state, slackId: value, verified: false };
}

export function signupReducer(state: SignupState, action: SignupAction): SignupState {
  switch (action.type) {
    case 'fieldChanged':
      return changeField(state, action.field, action.value);
    case 'idChecked':
      // 기다리는 사이 아이디를 고쳤다면 늦게 온 결과는 버린다.
      if (action.loginId !== state.loginId.trim()) return state;
      return { ...state, idCheck: { status: action.available ? 'available' : 'taken', loginId: action.loginId } };
    case 'idTakenAtSignup':
      // 계정 정보 단계로 돌아가 아이디만 다시 고르게 한다. 닉네임, 이름과 캐릭터는 그대로 둔다.
      return { ...state, step: 'credentials', idCheck: { status: 'taken', loginId: state.loginId.trim() } };
    case 'verified':
      return { ...state, verified: true };
    case 'verificationLost':
      // 인증이 만료되면 인증 단계로 돌아간다. 입력한 내용은 그대로 둔다.
      return { ...state, verified: false, step: 'verify' };
    case 'characterChanged':
      return { ...state, character: action.character };
    case 'next':
      return canAdvance(state) ? shift(state, 1) : state;
    case 'back':
      return shift(state, -1);
  }
}

/** 가입 요청 본문. 인증 토큰은 메인 프로세스가 붙인다. 팀은 가입한 뒤 팀 관리에서 정한다. */
export function toSignupInput(state: SignupState): SignupInput {
  return {
    loginId: state.loginId.trim(),
    nickname: state.nickname.trim(),
    name: state.name.trim(),
    password: state.password,
    character: state.character,
  };
}
