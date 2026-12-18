import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PixelIcon } from '../sprite/PixelIcon';
import type { IconName } from '../sprite/icons';
import { usePickerOpen } from './usePickerOpen';
import '../ui/ui.css';

const ICON_SCALE = 2;
/** 직접 적을 때의 글자 수. 가장 긴 표기('2026년 12월 18일(금)')가 들어간다. */
const TEXT_MAX = 16;


/** 날짜 칸과 시간 칸이 함께 받는 것 */
export interface PickerFieldBaseProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null | undefined;
  disabled?: boolean;
  /** 한 줄에 좁게 놓는 칸: 높이를 줄이고 이름은 읽어 주기만 한다. */
  compact?: boolean;
}

export interface PickerFieldProps extends PickerFieldBaseProps {
  icon: IconName;
  /** 칸에 보이는 글 */
  text: string;
  placeholder: string;
  /** 직접 적은 글을 값으로. 읽을 수 없으면 null이고, 그러면 전의 값으로 돌아간다. */
  parse: (text: string) => string | null;
  /** 펼친 창의 내용. pick의 isDone이 true면 다 골랐다는 뜻이라 창을 접는다. */
  renderList: (pick: (value: string, isDone: boolean) => void) => ReactNode;
}

/** 직접 적거나, 펼쳐서 고르는 칸. 펼친 창은 PickerGroup이 정한 자리에 나온다. */
export function PickerField(props: PickerFieldProps) {
  const { label, value, onChange, error, disabled = false, compact = false, icon, text, placeholder, parse, renderList } = props;
  const id = useId();
  /** 적는 중인 글. 적고 있지 않으면 null */
  const [draft, setDraft] = useState<string | null>(null);
  const { isOpen, slot, toggleRef, listRef, open, openByKeyboard, close, closeToToggle } = usePickerOpen({
    id,
    disabled,
    onEscape: () => setDraft(null),
  });
  const errorId = `${id}-error`;
  const panelId = `${id}-panel`;

  const commit = (): void => {
    if (draft === null) return;
    setDraft(null);
    const parsed = parse(draft);
    if (parsed !== null && parsed !== value) onChange(parsed);
  };
  const pick = (next: string, isDone: boolean): void => {
    setDraft(null);
    if (next !== value) onChange(next);
    if (isDone) closeToToggle();
  };

  const onInputKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      commit();
      return openByKeyboard();
    }
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || (draft === null && !isOpen)) return;
    // 적은 값을 받아들이는 Enter다. 폼은 한 번 더 눌러야 보낸다.
    event.preventDefault();
    commit();
    close();
  };

  return (
    <div className="field">
      <label className={compact ? 'visually-hidden' : 'field-label'} htmlFor={id}>
        {label}
      </label>
      <div
        className="pick-box"
        data-open={isOpen || undefined}
        data-compact={compact || undefined}
        data-disabled={disabled || undefined}
        data-invalid={error ? true : undefined}
      >
        <input
          id={id}
          className="pick-input"
          value={draft ?? text}
          placeholder={placeholder}
          maxLength={TEXT_MAX}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onClick={open}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={onInputKeyDown}
        />
        <button
          type="button"
          className="pick-toggle"
          ref={toggleRef}
          disabled={disabled}
          aria-label={`${label} 고르기`}
          aria-expanded={isOpen}
          aria-controls={isOpen ? panelId : undefined}
          onClick={(event) => {
            if (isOpen) return close();
            // detail이 0이면 마우스가 아니라 Enter나 스페이스로 누른 것이다.
            if (event.detail === 0) return openByKeyboard();
            open();
          }}
        >
          <PixelIcon name={icon} scale={ICON_SCALE} />
        </button>
      </div>
      {error && (
        <p className="field-error" id={errorId} role="alert">
          {error}
        </p>
      )}
      {isOpen &&
        slot &&
        createPortal(
          <div className="pick-list" ref={listRef} id={panelId} role="group" aria-label={`${label} 고르기`}>
            {renderList(pick)}
          </div>,
          slot,
        )}
    </div>
  );
}
