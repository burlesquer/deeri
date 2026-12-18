import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { LINE_HEIGHT } from './text-pages';
import './weekly-report.css';

export interface LinesFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** 한 번에 보이는 줄 수. 넘으면 칸 안에서 스크롤한다. */
  rows: number;
  maxLength: number;
  /** 주면 이름 옆에 "8 / 21줄"을 적는다(폭이 모자라 접힌 줄도 센다). 넘으면 onOverflow로 알린다. */
  maxLines?: number;
  onOverflow?: (over: boolean) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: string | null;
}

/**
 * 여러 줄 글칸. 쓰는 동안에는 막지 않고 줄 수만 알려 준다: 한글을 조합하는 도중에 잘라 내면 글자가 깨진다.
 * 접힌 줄은 같은 폭의 숨은 거울에 같은 글을 놓아 높이로 잰다.
 */
export function LinesField(props: LinesFieldProps) {
  const { label, value, onChange, rows, maxLength, maxLines, onOverflow, placeholder, disabled, error } = props;
  const id = useId();
  const mirrorRef = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState(0);

  useLayoutEffect(() => {
    const mirror = mirrorRef.current;
    if (!mirror) return undefined;
    const measure = (): void => setLines(Math.round(mirror.scrollHeight / LINE_HEIGHT));
    const observer = new ResizeObserver(measure);
    observer.observe(mirror);
    measure();
    return () => observer.disconnect();
  }, [value]);

  const over = maxLines !== undefined && value !== '' && lines > maxLines;
  const latestOverflow = useRef(onOverflow);
  latestOverflow.current = onOverflow;
  useLayoutEffect(() => latestOverflow.current?.(over), [over]);

  const shownError = over ? `${maxLines}줄까지 쓸 수 있습니다.` : error;

  return (
    <div className="field weekly-lines" style={{ '--rows': rows } as CSSProperties}>
      <div className="weekly-lines-head">
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
        {maxLines !== undefined && (
          <span className="field-label">
            {value === '' ? 0 : lines} / {maxLines}줄
          </span>
        )}
      </div>
      <div className="weekly-lines-box">
        <textarea
          id={id}
          className="field-input weekly-textarea"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={maxLength}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={shownError ? true : undefined}
          aria-describedby={shownError ? `${id}-error` : undefined}
          spellCheck={false}
        />
        {/* 마지막 줄바꿈 뒤의 빈 줄도 높이에 들게 한다. */}
        <div ref={mirrorRef} className="weekly-textarea-mirror" aria-hidden="true">
          {value.endsWith('\n') || value === '' ? `${value} ` : value}
        </div>
      </div>
      {shownError && (
        <p className="field-error" id={`${id}-error`} role="alert">
          {shownError}
        </p>
      )}
    </div>
  );
}
