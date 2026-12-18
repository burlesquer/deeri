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
  /**
   * 꺼져 있는 까닭(해요체, common/pet-bubble.ts의 길이 안에서). 주면 꺼진 버튼도 눌리고, 누르면 캐릭터가 말풍선으로 이 말을 한다.
   * 요청이 진행 중이라 꺼진 동안(busy)에는 말하지 않는다.
   */
  why?: string;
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
  why,
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  // 까닭을 말해 줄 버튼은 disabled 대신 aria-disabled로 끈다: disabled인 버튼은 눌러도 아무 일도 일어나지 않는다.
  const telling = Boolean(disabled) && !busy && why !== undefined;
  const classes = ['btn', `btn-${variant}`, `btn-${size}`, className].filter(Boolean).join(' ');
  return (
    <button
      {...rest}
      // 꺼진 제출 버튼이 양식을 보내지 않게 한다.
      type={telling ? 'button' : type}
      className={classes}
      disabled={telling ? undefined : disabled || busy}
      aria-disabled={telling || undefined}
      onClick={telling ? () => window.deeri.panel.tellPet(why) : onClick}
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
