import { useId } from 'react';
import './controls.css';

export interface SwitchProps {
  label: string;
  /** 이름 아래 한 줄 설명 */
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** 켜기/끄기 토글. 상태는 손잡이 위치와 ON/OFF 글자 둘 다로 보인다. */
export function Switch({ label, description, checked, onChange, disabled = false }: SwitchProps) {
  const labelId = useId();
  const descriptionId = useId();
  return (
    <div className="switch-row">
      <div className="switch-text">
        <span className="switch-label" id={labelId}>
          {label}
        </span>
        {description && (
          <span className="switch-description" id={descriptionId}>
            {description}
          </span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descriptionId : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-state" aria-hidden="true">
          {checked ? 'ON' : 'OFF'}
        </span>
        <span className="switch-knob" aria-hidden="true" />
      </button>
    </div>
  );
}
