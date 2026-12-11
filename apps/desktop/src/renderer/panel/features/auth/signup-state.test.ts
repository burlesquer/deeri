import { describe, expect, it } from 'vitest';
import {
  canAdvance,
  credentialErrors,
  ID_TAKEN_MESSAGE,
  idCheckStatus,
  loginIdToCheck,
  initialSignupState,
  SIGNUP_STEP_LABELS,
  SIGNUP_STEPS,
  signupReducer,
  toSignupInput,
  type SignupAction,
  type SignupState,
} from './signup-state';
import { formatCountdown, remainingSeconds } from './verification-timer';

const run = (state: SignupState, ...actions: SignupAction[]): SignupState =>
  actions.reduce(signupReducer, state);

const validCredentials: Partial<SignupState> = {
  verified: true,
  loginId: 'deekee_01',
  idCheck: { status: 'available', loginId: 'deekee_01' },
  nickname: '디키',
  name: '홍길동',
  password: 'password1',
  passwordConfirm: 'password1',
};

const atCharacter: SignupState = { ...initialSignupState, ...validCredentials, step: 'character' };

describe('signup steps', () => {
  it('runs 슬랙 verification, account info, then character', () => {
    expect(SIGNUP_STEPS).toEqual(['verify', 'credentials', 'character']);
    expect(SIGNUP_STEPS.map((step) => SIGNUP_STEP_LABELS[step])).toEqual(['Slack 인증', '계정 정보', '캐릭터 고르기']);
  });

  it('asks for neither an account type nor a team', () => {
    expect(Object.keys(initialSignupState).join(' ')).not.toMatch(/accountType|team/i);
    expect(Object.values(SIGNUP_STEP_LABELS).join(' ')).not.toMatch(/계정 유형|개인|팀/);
  });
});

describe('signupReducer', () => {
  it('starts on 슬랙 verification, unverified', () => {
    expect(initialSignupState).toMatchObject({ step: 'verify', verified: false });
  });

  it('does not go past verification until it succeeds', () => {
    expect(run(initialSignupState, { type: 'next' }).step).toBe('verify');
    expect(run(initialSignupState, { type: 'verified' }, { type: 'next' }).step).toBe('credentials');
  });

  it('stays on the first step when going back from it', () => {
    expect(run(initialSignupState, { type: 'back' }).step).toBe('verify');
  });

  it('requires verification again when the 슬랙 아이디 changes', () => {
    const verified = run(initialSignupState, { type: 'verified' });

    const changed = run(verified, { type: 'fieldChanged', field: 'slackId', value: 'U0NEWID12' });

    expect(changed).toMatchObject({ slackId: 'U0NEWID12', verified: false });
  });

  it('keeps verification when other fields change', () => {
    const verified = run(initialSignupState, { type: 'verified' });

    expect(run(verified, { type: 'fieldChanged', field: 'loginId', value: 'abcd' }).verified).toBe(true);
  });

  it('goes from account info straight to the character once the credentials are valid', () => {
    const invalid: SignupState = { ...initialSignupState, verified: true, step: 'credentials', loginId: 'ab' };

    expect(run(invalid, { type: 'next' }).step).toBe('credentials');
    expect(run({ ...invalid, ...validCredentials }, { type: 'next' }).step).toBe('character');
  });

  it('returns to verification when the 슬랙 verification is lost, keeping what was entered', () => {
    const lost = run(atCharacter, { type: 'verificationLost' });

    expect(lost).toMatchObject({ step: 'verify', verified: false, loginId: 'deekee_01', password: 'password1' });
  });

  it('goes back one step at a time and never past the last step', () => {
    expect(run(atCharacter, { type: 'next' }).step).toBe('character');
    expect(run(atCharacter, { type: 'back' }).step).toBe('credentials');
    expect(run(atCharacter, { type: 'back' }, { type: 'back' }).step).toBe('verify');
  });

  it('stores the chosen character without mutating the previous state', () => {
    const character = { body: 2, hat: 1, face: 0, neck: 2 };

    const next = run(atCharacter, { type: 'characterChanged', character });

    expect(next.character).toEqual(character);
    expect(atCharacter.character).toEqual(initialSignupState.character);
  });
});

describe('credentialErrors', () => {
  it('accepts valid credentials', () => {
    expect(credentialErrors({ ...initialSignupState, ...validCredentials })).toEqual({});
  });

  it('reports a short ID, a short password and a mismatch in Korean', () => {
    const errors = credentialErrors({
      ...initialSignupState,
      loginId: 'ab',
      password: 'short',
      passwordConfirm: 'different',
    });

    expect(errors.loginId).toMatch(/4자 이상/);
    expect(errors.password).toMatch(/8자 이상/);
    expect(errors.passwordConfirm).toBe('비밀번호가 서로 다릅니다.');
  });

  it('requires a real name, separate from the nickname', () => {
    expect(credentialErrors({ ...initialSignupState, ...validCredentials, name: '  ' }).name).toMatch(/이름/);
    expect(credentialErrors({ ...initialSignupState, ...validCredentials, name: '홍' }).name).toBe(
      '이름은 2자 이상이어야 합니다.',
    );
    expect(credentialErrors({ ...initialSignupState, ...validCredentials, name: '홍길동' }).name).toBeUndefined();
  });

  it('requires a nickname of at most 12 characters', () => {
    expect(credentialErrors({ ...initialSignupState, ...validCredentials, nickname: '  ' }).nickname).toBe(
      '닉네임을 입력해 주세요.',
    );
    expect(credentialErrors({ ...initialSignupState, ...validCredentials, nickname: '가'.repeat(13) }).nickname).toMatch(
      /12자 이하/,
    );
  });

  it('rejects characters outside letters, digits and underscore in the ID', () => {
    expect(credentialErrors({ ...initialSignupState, ...validCredentials, loginId: 'dee kee' }).loginId).toMatch(
      /영문, 숫자, 밑줄/,
    );
  });

});

describe('canAdvance', () => {
  it('is false on the last step, which submits instead', () => {
    expect(canAdvance(atCharacter)).toBe(false);
  });

  it('needs verification even when the credentials are valid', () => {
    expect(canAdvance({ ...atCharacter, step: 'credentials', verified: false })).toBe(false);
  });
});

describe('toSignupInput', () => {
  const filled: SignupState = { ...atCharacter, loginId: '  deekee_01  ' };

  it('sends only the ID, nickname, name, password and character', () => {
    expect(toSignupInput({ ...filled, nickname: '  디키  ', name: ' 홍길동 ' })).toEqual({
      loginId: 'deekee_01',
      nickname: '디키',
      name: '홍길동',
      password: 'password1',
      character: filled.character,
    });
  });

  it('never includes a team code, account type, verification token or password confirmation', () => {
    const input = toSignupInput(filled);

    for (const key of ['teamCode', 'accountType', 'verificationToken', 'passwordConfirm']) {
      expect(input).not.toHaveProperty(key);
    }
  });
});

describe('verification timer', () => {
  it('counts down to zero and never below', () => {
    expect(remainingSeconds(10_000, 4_001)).toBe(6);
    expect(remainingSeconds(10_000, 10_000)).toBe(0);
    expect(remainingSeconds(10_000, 99_000)).toBe(0);
  });

  it('formats seconds as m:ss', () => {
    expect(formatCountdown(300)).toBe('5:00');
    expect(formatCountdown(299)).toBe('4:59');
    expect(formatCountdown(5)).toBe('0:05');
    expect(formatCountdown(-3)).toBe('0:00');
  });
});

describe('login 아이디 duplicate check', () => {
  const typed: SignupState = { ...initialSignupState, ...validCredentials, step: 'credentials', idCheck: { status: 'unchecked' } };
  const checked = (available: boolean): SignupState => run(typed, { type: 'idChecked', loginId: 'deekee_01', available });

  it('does not let the account step advance until the typed 아이디 was checked and is available', () => {
    expect(canAdvance(typed)).toBe(false);
    expect(canAdvance(checked(false))).toBe(false);
    expect(canAdvance(checked(true))).toBe(true);
    expect(run(typed, { type: 'next' }).step).toBe('credentials');
    expect(run(checked(true), { type: 'next' }).step).toBe('character');
  });

  it('still needs the other fields to be valid after the 아이디 is confirmed', () => {
    expect(canAdvance({ ...checked(true), nickname: '' })).toBe(false);
    expect(canAdvance({ ...checked(true), name: '' })).toBe(false);
  });

  it('clears the result when the 아이디 is edited, even back to the same text', () => {
    const edited = run(checked(true), { type: 'fieldChanged', field: 'loginId', value: 'deekee_02' });
    const retyped = run(edited, { type: 'fieldChanged', field: 'loginId', value: 'deekee_01' });

    expect(idCheckStatus(edited)).toBe('unchecked');
    expect(idCheckStatus(retyped)).toBe('unchecked');
    expect(canAdvance(retyped)).toBe(false);
  });

  it('keeps the result when another field is edited', () => {
    expect(idCheckStatus(run(checked(true), { type: 'fieldChanged', field: 'nickname', value: '새이름' }))).toBe('available');
  });

  it('drops a late answer for an 아이디 that is no longer in the field', () => {
    const edited = run(typed, { type: 'fieldChanged', field: 'loginId', value: 'other_id' });

    expect(run(edited, { type: 'idChecked', loginId: 'deekee_01', available: true }).idCheck).toEqual({ status: 'unchecked' });
  });

  it('matches the checked 아이디 ignoring surrounding spaces', () => {
    const spaced = { ...typed, loginId: '  deekee_01 ' };

    expect(idCheckStatus(run(spaced, { type: 'idChecked', loginId: 'deekee_01', available: true }))).toBe('available');
  });

  it('marks a taken 아이디 on the field', () => {
    expect(idCheckStatus(checked(false))).toBe('taken');
    expect(credentialErrors(checked(false)).loginId).toBe(ID_TAKEN_MESSAGE);
    expect(credentialErrors(checked(true)).loginId).toBeUndefined();
  });

  it('asks the server only about a well-formed ID, trimmed', () => {
    expect(loginIdToCheck({ ...typed, loginId: ' deekee_01 ' })).toBe('deekee_01');
    expect(loginIdToCheck({ ...typed, loginId: 'ab' })).toBeNull();
    expect(loginIdToCheck({ ...typed, loginId: 'dee kee' })).toBeNull();
    expect(loginIdToCheck({ ...typed, loginId: '' })).toBeNull();
  });

  it('goes back to the account step when signup says the 아이디 was taken meanwhile, keeping nickname and character', () => {
    const character = { body: 2, hat: 1, face: 1, neck: 0 };
    const submitted: SignupState = { ...checked(true), step: 'character', character };

    const back = run(submitted, { type: 'idTakenAtSignup' });

    expect(back.step).toBe('credentials');
    expect(idCheckStatus(back)).toBe('taken');
    expect(credentialErrors(back).loginId).toBe(ID_TAKEN_MESSAGE);
    expect(canAdvance(back)).toBe(false);
    expect(back).toMatchObject({ nickname: '디키', character, verified: true, password: 'password1' });
  });

  it('keeps the checked 아이디 through a lost verification so it can be re-used after verifying again', () => {
    const lost = run(checked(true), { type: 'verificationLost' });

    expect(lost.step).toBe('verify');
    expect(idCheckStatus(lost)).toBe('available');
    expect(canAdvance({ ...lost, step: 'credentials' })).toBe(false);
  });
});
