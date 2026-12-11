import { LIMITS } from '@deeri/shared';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  passwordChangeErrors,
  profileChangeErrors,
  profileFormOf,
  type PasswordChangeForm,
  type ProfileForm,
} from '../../../../common/account-rules';
import { useRequest, type RequestState } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { isDirty } from '../../../shared/ui/discard-guard';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { FormActions } from '../../../shared/ui/FormActions';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { TextField } from '../../../shared/ui/TextField';

interface EditorProps {
  onSaved: () => void;
  onCancel: () => void;
}

interface EditorFormProps {
  title: string;
  request: RequestState;
  /** 처음 값에서 달라진 입력이 있는지 */
  dirty: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  children: ReactNode;
}

/** 수정하는 폼의 공통 틀: 제목, 입력칸들, 서버 오류, 취소와 저장 */
function EditorForm({ title, request, dirty, onSubmit, onCancel, children }: EditorFormProps) {
  const guard = useDiscardGuard({ dirty, busy: request.busy, onClose: onCancel });
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form className="account-editor" onSubmit={submit} noValidate aria-label={title}>
      <div className="account-editor-title">
        <FormTitle title={title} />
      </div>
      {children}
      <ErrorNotice error={request.error} />
      <FormActions onCancel={guard.requestClose} cancelDisabled={request.busy}>
        <Button type="submit" size="small" variant="primary" busy={request.busy} busyLabel="저장 중">
          저장
        </Button>
      </FormActions>
      {guard.dialog}
    </form>
  );
}

interface ProfileEditorProps extends EditorProps {
  current: { nickname: string; name: string | null };
}

/** 닉네임(팀원에게 보이는 이름)과 이름(문서에 쓰는 실명)을 함께 고친다. 서버에도 둘을 함께 보낸다. */
export function ProfileEditor({ current, onSaved, onCancel }: ProfileEditorProps) {
  const [initial] = useState<ProfileForm>(() => profileFormOf(current));
  const [form, setForm] = useState<ProfileForm>(initial);
  const [showErrors, setShowErrors] = useState(false);
  const request = useRequest();
  const errors = showErrors ? profileChangeErrors(form, current) : {};
  const change = (field: keyof ProfileForm) => (text: string): void => {
    setForm((value) => ({ ...value, [field]: text }));
    setShowErrors(false);
  };

  const submit = async (): Promise<void> => {
    setShowErrors(true);
    if (Object.keys(profileChangeErrors(form, current)).length > 0) return;
    const input = { nickname: form.nickname.trim(), name: form.name.trim() };
    // 저장되면 메인 프로세스가 session:changed로 새 닉네임과 이름을 두 창에 알린다.
    if (await request.run(() => window.deeri.me.updateProfile(input))) onSaved();
  };

  return (
    <EditorForm title="닉네임·이름 수정" request={request} dirty={isDirty(initial, form)} onSubmit={() => void submit()} onCancel={onCancel}>
      <div className="field-pair">
        <TextField
          label="닉네임"
          value={form.nickname}
          onChange={change('nickname')}
          error={errors.nickname}
          hint="팀원에게 보이는 이름"
          maxLength={LIMITS.nicknameMax}
          autoComplete="nickname"
          disabled={request.busy}
          autoFocus
        />
        <TextField
          label="이름"
          value={form.name}
          onChange={change('name')}
          error={errors.name}
          hint="실명"
          maxLength={LIMITS.realNameMax}
          autoComplete="name"
          disabled={request.busy}
        />
      </div>
    </EditorForm>
  );
}

const EMPTY_PASSWORD_FORM: PasswordChangeForm = { currentPassword: '', newPassword: '', confirm: '' };

export function PasswordEditor({ onSaved, onCancel }: EditorProps) {
  const [form, setForm] = useState<PasswordChangeForm>(EMPTY_PASSWORD_FORM);
  const [showErrors, setShowErrors] = useState(false);
  const request = useRequest();
  const errors = showErrors ? passwordChangeErrors(form) : {};
  const change = (field: keyof PasswordChangeForm) => (text: string): void =>
    setForm((value) => ({ ...value, [field]: text }));

  const submit = async (): Promise<void> => {
    setShowErrors(true);
    if (Object.keys(passwordChangeErrors(form)).length > 0) return;
    const input = { currentPassword: form.currentPassword, newPassword: form.newPassword };
    // 보낸 비밀번호는 결과와 상관없이 바로 화면 상태에서 지운다.
    setForm(EMPTY_PASSWORD_FORM);
    setShowErrors(false);
    if (await request.run(() => window.deeri.me.changePassword(input))) onSaved();
  };

  return (
    <EditorForm title="비밀번호 수정" request={request} dirty={isDirty(EMPTY_PASSWORD_FORM, form)} onSubmit={() => void submit()} onCancel={onCancel}>
      <TextField
        label="현재 비밀번호"
        type="password"
        value={form.currentPassword}
        onChange={change('currentPassword')}
        error={errors.currentPassword}
        maxLength={LIMITS.passwordMax}
        autoComplete="current-password"
        disabled={request.busy}
        autoFocus
      />
      <TextField
        label="새 비밀번호"
        type="password"
        value={form.newPassword}
        onChange={change('newPassword')}
        error={errors.newPassword}
        maxLength={LIMITS.passwordMax}
        autoComplete="new-password"
        disabled={request.busy}
      />
      <TextField
        label="새 비밀번호 확인"
        type="password"
        value={form.confirm}
        onChange={change('confirm')}
        error={errors.confirm}
        maxLength={LIMITS.passwordMax}
        autoComplete="new-password"
        disabled={request.busy}
      />
      <p className="account-editor-note">8자 이상. 다른 기기에서는 로그아웃됩니다.</p>
    </EditorForm>
  );
}
