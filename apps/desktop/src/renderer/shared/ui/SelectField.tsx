import { useId, type SelectHTMLAttributes } from 'react';
import { needsPlaceholder, shownSelectValue, toSelectOptions, type SelectOptionInput } from './select-options';
import './ui.css';

const DEFAULT_PLACEHOLDER = '선택';

export interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  options: readonly SelectOptionInput[];
  onChange: (value: string) => void;
  /** 필드 아래에 보여 줄 검증 메시지 */
  error?: string | null;
  hint?: string;
  /** 아직 고르지 않았을 때 보이는 말. 기본은 "선택" */
  placeholder?: string;
}

/** 드롭다운. TextField와 같은 틀(이름, 설명, 오류)에 네이티브 select를 넣는다. */
export function SelectField(props: SelectFieldProps) {
  const { label, value, options, onChange, error, hint, placeholder = DEFAULT_PLACEHOLDER, id, ...rest } = props;
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const errorId = `${selectId}-error`;
  const hintId = `${selectId}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ');
  const choices = toSelectOptions(options);

  return (
    <div className="field">
      <label className="field-label" htmlFor={selectId}>
        {label}
      </label>
      <div className="field-row">
        <select
          {...rest}
          id={selectId}
          className="field-input field-select"
          value={shownSelectValue(value, choices)}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
        >
          {needsPlaceholder(value, choices) && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {choices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </div>
      {hint && !error && (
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
