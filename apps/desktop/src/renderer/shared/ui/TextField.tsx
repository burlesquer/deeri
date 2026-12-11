import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import './ui.css';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** 필드 아래에 보여 줄 검증 메시지 */
  error?: string | null;
  hint?: string;
  /** 확인이 끝났다는 안내 (예: 사용할 수 있는 ID). 오류가 없을 때 hint 대신 보인다. */
  success?: string | null;
  /** 입력칸 바로 옆에 붙는 버튼들 */
  addon?: ReactNode;
}

export function TextField({ label, value, onChange, error, hint, success, addon, id, ...rest }: TextFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const successId = `${inputId}-success`;
  const describedBy = [error ? errorId : null, success && !error ? successId : null, hint ? hintId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="field">
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      <div className="field-row">
        <input
          {...rest}
          id={inputId}
          className="field-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          spellCheck={false}
        />
        {addon}
      </div>
      {success && !error && (
        <p className="field-success" id={successId} role="status">
          {success}
        </p>
      )}
      {hint && !error && !success && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
