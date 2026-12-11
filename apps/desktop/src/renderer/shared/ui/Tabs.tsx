import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { AlertMark } from './AlertMark';
import './controls.css';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  /** 이 탭에 확인할 것이 있으면 그 뜻. 이름 앞에 느낌표가 붙는다. */
  alert?: string | null;
}

export interface TabsProps<T extends string> {
  /** 화면 낭독기에 읽어 줄 탭 묶음 이름 */
  label: string;
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** 한 줄에 놓을 탭 수. 기본은 전부 한 줄 */
  columns?: number;
}

/** 탭과 그 본문을 잇는 id. Tabs와 본문이 같은 규칙을 쓴다. */
export const tabId = (id: string): string => `tab-${id}`;
export const tabPanelId = (id: string): string => `tabpanel-${id}`;

/** 한 줄(또는 격자)짜리 탭. 좌우 화살표로 옮겨 다닌다. */
export function Tabs<T extends string>({ label, tabs, value, onChange, columns }: TabsProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);
  const style = { '--tab-columns': columns ?? tabs.length } as CSSProperties;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const index = tabs.findIndex((tab) => tab.id === value);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    if (!next) return;
    onChange(next.id);
    listRef.current?.querySelector<HTMLButtonElement>(`#${tabId(next.id)}`)?.focus();
  };

  return (
    <div ref={listRef} className="tabs" role="tablist" aria-label={label} style={style} onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={tabId(tab.id)}
          className="tab"
          aria-selected={tab.id === value}
          aria-controls={tabPanelId(tab.id)}
          tabIndex={tab.id === value ? 0 : -1}
          onClick={() => onChange(tab.id)}
        >
          {tab.alert && <AlertMark label={tab.alert} />}
          {tab.label}
        </button>
      ))}
    </div>
  );
}
