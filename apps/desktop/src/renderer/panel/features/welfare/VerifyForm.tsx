import { WELFARE_LIMITS, type WelfareVerifyRequest } from '@deeri/shared';
import { useId, useState, type FormEvent } from 'react';
import { STORED_HERE_NOTE, VERIFY_DETAILS } from '../../../../common/welfare-account';
import { Button } from '../../../shared/ui/Button';
import { CancelButton } from '../../../shared/ui/CancelButton';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { isDirty } from '../../../shared/ui/discard-guard';
import { TextField } from '../../../shared/ui/TextField';
import {
  CARD_NUMBER_INPUT_MAX,
  cardNumberInput,
  EMPTY_VERIFY_FORM,
  validateVerifyForm,
  type VerifyFormErrors,
  type VerifyFormValues,
} from './forms';

export interface VerifyFormProps {
  /** 재인증이면 접을 수 있다: 제목 줄과 닫는 ✕가 보인다. */
  onCancel?: () => void;
  busy: boolean;
  onSubmit: (input: WelfareVerifyRequest) => void;
}

/**
 * 접어 둔 자세한 설명. 펼치면 패널이 내용 높이에 맞춰 커진다(스크롤하지 않는다).
 * 펼쳤는지는 기억하지 않는다: 폼을 다시 열면 접혀 있다.
 */
function VerifyDetails() {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  return (
    <div className="verify-details">
      <button
        type="button"
        className="verify-details-toggle"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="verify-details-label">자세히</span>
      </button>
      <ul className="verify-details-list" id={regionId} hidden={!open}>
        {VERIFY_DETAILS.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

const REVERIFY_TITLE = '재인증';

/** 우리카드 인증 폼. 비밀번호와 카드번호는 보내는 즉시 화면 상태에서 지운다. */
export function VerifyForm({ onCancel, busy, onSubmit }: VerifyFormProps) {
  const [values, setValues] = useState<VerifyFormValues>(EMPTY_VERIFY_FORM);
  const [errors, setErrors] = useState<VerifyFormErrors>({});

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const result = validateVerifyForm(values);
    // 성공하든 실패하든 비밀번호는 입력칸에 남기지 않는다.
    if (!result.ok) {
      setValues({ ...values, cardPassword: '' });
      return setErrors(result.errors);
    }
    // 보낸 뒤에는 카드번호도 화면에 남기지 않는다(메인 프로세스가 가린 값만 돌려준다).
    setValues({ ...values, cardPassword: '', cardNumber: '' });
    setErrors({});
    onSubmit(result.data);
  };

  return (
    <form className="stack stack-tight" onSubmit={submit} noValidate>
      {onCancel && <FormTitle title={REVERIFY_TITLE} />}
      <TextField
        label="우리카드 아이디"
        value={values.cardLoginId}
        onChange={(cardLoginId) => setValues({ ...values, cardLoginId })}
        error={errors.cardLoginId}
        maxLength={WELFARE_LIMITS.cardLoginIdMax}
        autoComplete="off"
        disabled={busy}
      />
      <TextField
        label="비밀번호"
        type="password"
        value={values.cardPassword}
        onChange={(cardPassword) => setValues({ ...values, cardPassword })}
        error={errors.cardPassword}
        maxLength={WELFARE_LIMITS.cardPasswordMax}
        autoComplete="off"
        disabled={busy}
      />
      <TextField
        label="카드번호"
        value={values.cardNumber}
        onChange={(raw) => setValues({ ...values, cardNumber: cardNumberInput(raw) })}
        error={errors.cardNumber}
        inputMode="numeric"
        placeholder="1234-5678-9012-3456"
        maxLength={CARD_NUMBER_INPUT_MAX}
        autoComplete="off"
        disabled={busy}
      />
      <div className="verify-actions">
        <p className="verify-stored">{STORED_HERE_NOTE}</p>
        {onCancel && <CancelButton dirty={isDirty(EMPTY_VERIFY_FORM, values)} busy={busy} onCancel={onCancel} />}
        <Button type="submit" variant="primary" busy={busy} busyLabel="요청 중">
          인증
        </Button>
      </div>
      <VerifyDetails />
    </form>
  );
}
