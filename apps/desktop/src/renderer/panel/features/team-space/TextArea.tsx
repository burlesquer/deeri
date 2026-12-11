import { useId } from 'react';

export interface TextAreaProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** 입력칸의 줄 수. 가장 길게 접히는 글이 들어가는 값이라 입력칸은 스크롤하지 않는다. */
  rows: number;
  maxLength: number;
  /** 입력칸 아래 한 줄: 오류가 없을 때 보인다(글자 수 등). */
  hint: string;
  error?: string | null;
  disabled?: boolean;
}

/** 여러 줄 입력칸. 모양과 접근성 연결은 TextField와 같다. */
export function TextArea({ label, value, onChange, rows, maxLength, hint, error, disabled }: TextAreaProps) {
  const inputId = useId();
  const noteId = `${inputId}-note`;
  return (
    <div className="field">
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      <textarea
        id={inputId}
        className="field-input space-textarea space-wrap"
        rows={rows}
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={noteId}
        spellCheck={false}
      />
      {error ? (
        <p className="field-error" id={noteId} role="alert">
          {error}
        </p>
      ) : (
        <p className="field-hint" id={noteId}>
          {hint}
        </p>
      )}
    </div>
  );
}
