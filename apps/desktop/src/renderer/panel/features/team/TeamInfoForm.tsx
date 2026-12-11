import { LIMITS } from '@deeri/shared';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { ClientError } from '../../../../common/result';
import {
  EMPTY_TEAM_INFO,
  isTeamInfoUnchanged,
  TEAM_INFO_UNCHANGED_MESSAGE,
  teamInfoErrors,
  teamInfoRequest,
  type TeamInfoErrors,
  type TeamInfoForm as TeamInfoValues,
} from '../../../../common/team-info';
import { Button } from '../../../shared/ui/Button';
import { isDirty } from '../../../shared/ui/discard-guard';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { FormActions } from '../../../shared/ui/FormActions';
import { TextField } from '../../../shared/ui/TextField';

export interface TeamInfoFormProps {
  /** 고칠 때의 지금 값. 없으면 새 팀을 만드는 빈 폼이다. */
  current?: TeamInfoValues;
  submitLabel: string;
  busyLabel: string;
  onSubmit: (values: TeamInfoValues) => void;
  /** 다른 화면 안에 펼친 폼이면 true: 버튼을 작게 그린다. */
  compact?: boolean;
  /** 펼친 폼을 그만둔다. 주면 주 버튼 왼쪽에 「취소」가 나온다. */
  onCancel?: () => void;
  busy: boolean;
  error: ClientError | null;
}

/** 부서명과 팀명을 받는 폼(새 팀 만들기, 팀 정보 수정). 요청은 부모가 보낸다. */
export function TeamInfoForm({ current, submitLabel, busyLabel, onSubmit, compact = false, onCancel, busy, error }: TeamInfoFormProps) {
  const [initial] = useState<TeamInfoValues>(current ?? EMPTY_TEAM_INFO);
  const [values, setValues] = useState<TeamInfoValues>(initial);
  const [errors, setErrors] = useState<TeamInfoErrors>({});
  const [unchanged, setUnchanged] = useState(false);

  const change = (field: keyof TeamInfoValues) => (text: string): void => {
    setValues((value) => ({ ...value, [field]: text }));
    setUnchanged(false);
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const request = teamInfoRequest(values);
    setErrors(teamInfoErrors(values));
    if (!request) return;
    if (current && isTeamInfoUnchanged(values, current)) return setUnchanged(true);
    onSubmit(request);
  };

  const submitButton = (
    <Button type="submit" size={compact ? 'small' : undefined} variant="primary" busy={busy} busyLabel={busyLabel}>
      {submitLabel}
    </Button>
  );

  return (
    <form className="stack stack-tight" onSubmit={submit} noValidate>
      <div className="field-pair">
        <TextField
          label="부서명"
          value={values.department}
          onChange={change('department')}
          error={errors.department}
          hint="예: 보안연구소"
          maxLength={LIMITS.departmentNameMax}
          disabled={busy}
          autoFocus
        />
        <TextField
          label="팀명"
          value={values.name}
          onChange={change('name')}
          error={errors.name ?? (unchanged ? TEAM_INFO_UNCHANGED_MESSAGE : null)}
          hint="예: 플랫폼팀"
          maxLength={LIMITS.teamNameMax}
          disabled={busy}
        />
      </div>
      <ErrorNotice error={error} />
      {onCancel ? (
        <CancelableActions dirty={isDirty(initial, values)} busy={busy} compact={compact} onCancel={onCancel}>
          {submitButton}
        </CancelableActions>
      ) : (
        <div className="team-form-actions">{submitButton}</div>
      )}
    </form>
  );
}

interface CancelableActionsProps {
  dirty: boolean;
  busy: boolean;
  compact: boolean;
  onCancel: () => void;
  children: ReactNode;
}

/** 그만둘 수 있는 폼의 버튼 줄: 「취소 | 주 동작」과, 쓰던 내용이 있을 때 묻는 확인 창 */
function CancelableActions({ dirty, busy, compact, onCancel, children }: CancelableActionsProps) {
  const guard = useDiscardGuard({ dirty, busy, onClose: onCancel });
  return (
    <>
      <FormActions onCancel={guard.requestClose} cancelDisabled={busy} size={compact ? 'small' : 'normal'}>
        {children}
      </FormActions>
      {guard.dialog}
    </>
  );
}
