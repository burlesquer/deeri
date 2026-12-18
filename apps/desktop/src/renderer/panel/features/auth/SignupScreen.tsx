import { WHY } from '../../why';
import { LIMITS } from '@deeri/shared';
import { useCallback, useEffect, useReducer, useState, type FormEvent } from 'react';
import { NETWORK_ERROR_MESSAGE, type ClientError } from '../../../../common/result';
import { useRequest } from '../../../shared/hooks/useRequest';
import { PixelIcon } from '../../../shared/sprite/PixelIcon';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { TextField } from '../../../shared/ui/TextField';
import { CharacterPicker } from '../character/CharacterPicker';
import type { ScreenProps } from '../../router';
import {
  canAdvance,
  credentialErrors,
  ID_AVAILABLE_MESSAGE,
  idCheckStatus,
  loginIdToCheck,
  initialSignupState,
  NICKNAME_HINT,
  REAL_NAME_HINT,
  SIGNUP_STEP_LABELS,
  SIGNUP_STEPS,
  signupReducer,
  toSignupInput,
  type SignupAction,
  type SignupState,
} from './signup-state';
import { SlackVerification } from './SlackVerification';
import './auth.css';

interface StepProps {
  state: SignupState;
  dispatch: (action: SignupAction) => void;
}

function Stepper({ state }: { state: SignupState }) {
  const currentIndex = SIGNUP_STEPS.indexOf(state.step);
  return (
    <ol className="stepper" aria-label="가입 단계">
      {SIGNUP_STEPS.map((step, index) => {
        const done = index < currentIndex;
        return (
          <li
            key={step}
            className="stepper-item"
            data-done={done || undefined}
            aria-current={index === currentIndex ? 'step' : undefined}
          >
            <span className="stepper-number">
              {done ? <PixelIcon name="check" /> : index + 1}
              {done && <span className="visually-hidden">완료</span>}
            </span>
            <span className="stepper-label">{SIGNUP_STEP_LABELS[step]}</span>
          </li>
        );
      })}
    </ol>
  );
}

function VerifyStep({ state, dispatch, onVerified }: StepProps & { onVerified: () => void }) {
  return (
    <div className="stack">
      <SlackVerification
        purpose="signup"
        slackId={state.slackId}
        onSlackIdChange={(value) => dispatch({ type: 'fieldChanged', field: 'slackId', value })}
        verified={state.verified}
        onVerified={() => {
          onVerified();
          dispatch({ type: 'verified' });
        }}
        onReset={() => dispatch({ type: 'fieldChanged', field: 'slackId', value: state.slackId })}
      />
      <div className="row row-end">
        <Button variant="primary" onClick={() => dispatch({ type: 'next' })} disabled={!canAdvance(state)}>
          다음
        </Button>
      </div>
    </div>
  );
}

interface CredentialsStepProps extends StepProps {
  /** 중복 확인 요청의 실패(인증 만료, 요청 과다 등)를 화면 아래 안내로 올린다. */
  onCheckError: (error: ClientError | null) => void;
}

function CredentialsStep({ state, dispatch, onCheckError }: CredentialsStepProps) {
  const [showErrors, setShowErrors] = useState(false);
  const [idFormatError, setIdFormatError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const status = idCheckStatus(state);
  const errors = credentialErrors(state);
  // 이미 쓰이는 아이디라는 결과는 누르지 않아도 바로 보인다. 나머지는 다음을 눌렀을 때부터 보인다.
  const idError = idFormatError ?? (status === 'taken' || showErrors ? errors.loginId : undefined);
  const change = (field: 'loginId' | 'nickname' | 'name' | 'password' | 'passwordConfirm') => (value: string) =>
    dispatch({ type: 'fieldChanged', field, value });

  const check = async (): Promise<void> => {
    if (checking) return;
    const loginId = loginIdToCheck(state);
    // 형식이 맞지 않는 아이디는 서버에 묻지 않는다.
    setIdFormatError(loginId === null ? (errors.loginId ?? null) : null);
    if (loginId === null) return;
    setChecking(true);
    onCheckError(null);
    const result = await window.deeri.auth.checkLoginId({ loginId }).catch(() => null);
    setChecking(false);
    if (result?.ok) dispatch({ type: 'idChecked', loginId, available: result.data.available });
    else onCheckError(result?.error ?? { code: 'NETWORK', message: NETWORK_ERROR_MESSAGE });
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setShowErrors(true);
    dispatch({ type: 'next' });
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <TextField
        label="아이디"
        value={state.loginId}
        onChange={(value) => {
          setIdFormatError(null);
          change('loginId')(value);
        }}
        // Enter는 다음 단계로 넘기지 않고 중복 확인을 한다.
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          void check();
        }}
        error={idError}
        success={status === 'available' ? ID_AVAILABLE_MESSAGE : null}
        hint="영문, 숫자, 밑줄(_) 4~20자. 중복 확인이 필요합니다."
        maxLength={LIMITS.loginIdMax}
        autoComplete="username"
        autoFocus
        addon={
          <Button onClick={() => void check()} busy={checking} busyLabel="확인 중">
            중복 확인
          </Button>
        }
      />
      {/* 닉네임은 팀원에게 보이는 이름, 이름은 복리후생비 장부 같은 문서에 쓰는 실명이다. */}
      <div className="field-pair">
        <TextField
          label="닉네임"
          value={state.nickname}
          onChange={change('nickname')}
          error={showErrors ? errors.nickname : undefined}
          hint={NICKNAME_HINT}
          maxLength={LIMITS.nicknameMax}
          autoComplete="nickname"
        />
        <TextField
          label="이름"
          value={state.name}
          onChange={change('name')}
          error={showErrors ? errors.name : undefined}
          hint={REAL_NAME_HINT}
          maxLength={LIMITS.realNameMax}
          autoComplete="name"
        />
      </div>
      <TextField
        label="비밀번호"
        type="password"
        value={state.password}
        onChange={change('password')}
        error={showErrors ? errors.password : undefined}
        hint="8자 이상"
        autoComplete="new-password"
      />
      <TextField
        label="비밀번호 확인"
        type="password"
        value={state.passwordConfirm}
        onChange={change('passwordConfirm')}
        error={showErrors ? errors.passwordConfirm : undefined}
        autoComplete="new-password"
      />
      <div className="row row-between">
        <Button onClick={() => dispatch({ type: 'back' })}>이전</Button>
        {/* 지금 입력된 아이디를 확인해 쓸 수 있다고 나온 뒤에만 넘어갈 수 있다. */}
        <Button type="submit" variant="primary" disabled={status !== 'available'} why={WHY.idCheckFirst}>
          다음
        </Button>
      </div>
    </form>
  );
}

export function SignupScreen({ navigate }: ScreenProps) {
  const [state, dispatch] = useReducer(signupReducer, initialSignupState);
  const request = useRequest();
  const [checkError, setCheckError] = useState<ClientError | null>(null);
  const clearError = request.clearError;
  const onVerified = useCallback(() => {
    clearError();
    setCheckError(null);
  }, [clearError]);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const user = await request.run(() => window.deeri.auth.signup(toSignupInput(state)));
    // 가입하면 바로 로그인된다. 펫은 session:changed를 받아 스스로 바뀐다.
    if (user) window.deeri.panel.close();
  };

  // 가입 요청이나 중복 확인에서 인증이 만료됐다고 하면 슬랙 인증 단계로 돌아간다. 서버의 안내는 아래에 그대로 보인다.
  const error = request.error ?? checkError;
  const lostVerification = error?.code === 'VERIFICATION_TOKEN_INVALID';
  useEffect(() => {
    if (lostVerification) dispatch({ type: 'verificationLost' });
  }, [lostVerification]);

  // 확인한 뒤 그사이 다른 사람이 아이디를 가져갔다: 계정 정보 단계로 돌아가 아이디 칸에 표시한다.
  const idTaken = request.error?.code === 'LOGIN_ID_TAKEN';
  useEffect(() => {
    if (!idTaken) return;
    dispatch({ type: 'idTakenAtSignup' });
    clearError();
  }, [idTaken, clearError]);

  return (
    <div className="stack">
      <Stepper state={state} />
      {state.step === 'verify' && <VerifyStep state={state} dispatch={dispatch} onVerified={onVerified} />}
      {state.step === 'credentials' && (
        <CredentialsStep state={state} dispatch={dispatch} onCheckError={setCheckError} />
      )}
      {state.step === 'character' && (
        <form className="stack" onSubmit={submit} noValidate>
          <CharacterPicker
            value={state.character}
            onChange={(character) => dispatch({ type: 'characterChanged', character })}
            disabled={request.busy}
          />
          <div className="row row-between">
            <Button onClick={() => dispatch({ type: 'back' })} disabled={request.busy}>
              이전
            </Button>
            <Button type="submit" variant="primary" busy={request.busy} busyLabel="가입 중">
              가입하기
            </Button>
          </div>
        </form>
      )}
      <ErrorNotice error={error} />
      {state.step === 'verify' && (
        <Button variant="link" onClick={() => navigate('login')}>
          이미 계정이 있어요
        </Button>
      )}
    </div>
  );
}
