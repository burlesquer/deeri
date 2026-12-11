import type { ButtonHTMLAttributes, ReactNode } from 'react';
import './ui.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary는 검정 바탕, link는 밑줄 글자 */
  variant?: 'default' | 'primary' | 'link';
  size?: 'normal' | 'small';
  /** 요청이 진행 중: 누를 수 없고 busyLabel을 보여 준다. */
  busy?: boolean;
  busyLabel?: string;
  /** 선택된 토글/칩 */
  pressed?: boolean;
  children: ReactNode;
}

const DEFAULT_BUSY_LABEL = '처리 중';

export function Button({
  variant = 'default',
  size = 'normal',
  busy = false,
  busyLabel = DEFAULT_BUSY_LABEL,
  pressed,
  type = 'button',
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  const classes = ['btn', `btn-${variant}`, `btn-${size}`, className].filter(Boolean).join(' ');
  return (
    <button
      {...rest}
      type={type}
      className={classes}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-pressed={pressed}
    >
      {busy ? (
        <>
          {busyLabel}
          <span className="btn-dots" aria-hidden="true" />
        </>
      ) : (
        children
      )}
    </button>
  );
}
