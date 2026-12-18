import { useRef, type KeyboardEvent, type ReactNode } from 'react';

const ROWS_AND_COLUMNS = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] } as const;

export interface PickerCellInfo {
  key: string;
  /** 화면 낭독기에 읽어 줄 말. 없으면 보이는 글을 읽는다. */
  label?: string;
  content: ReactNode;
  selected: boolean;
  disabled?: boolean;
  onPick: () => void;
}

export interface PickerGridProps {
  label: string;
  columns: number;
  /** null은 빈칸 */
  cells: readonly (PickerCellInfo | null)[];
}

/** 칸을 늘어놓은 표. 탭 키로는 한 번만 멈추고, 그 안에서는 방향키로 옮겨 다닌다. */
export function PickerGrid({ label, columns, cells }: PickerGridProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const selectedAt = cells.findIndex((cell) => cell?.selected && !cell.disabled);
  const tabStop = selectedAt >= 0 ? selectedAt : cells.findIndex((cell) => cell !== null && !cell.disabled);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.key in ROWS_AND_COLUMNS)) return;
    event.preventDefault();
    const [rows, steps] = ROWS_AND_COLUMNS[event.key as keyof typeof ROWS_AND_COLUMNS];
    const delta = rows * columns + steps;
    const all = [...(gridRef.current?.children ?? [])];
    // 빈칸과 고를 수 없는 칸은 건너뛴다.
    for (let index = all.indexOf(event.target as Element) + delta; index >= 0 && index < all.length; index += delta) {
      const next = all[index];
      if (next instanceof HTMLButtonElement && !next.disabled) return next.focus();
    }
  };

  return (
    <div
      className="pick-grid"
      role="group"
      aria-label={label}
      ref={gridRef}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      onKeyDown={onKeyDown}
    >
      {cells.map((cell, index) =>
        cell ? (
          <button
            type="button"
            className="pick-cell"
            key={cell.key}
            aria-label={cell.label}
            aria-pressed={cell.selected}
            disabled={cell.disabled}
            tabIndex={index === tabStop ? 0 : -1}
            onClick={cell.onPick}
          >
            {cell.content}
          </button>
        ) : (
          <span className="pick-cell" key={`blank-${index}`} />
        ),
      )}
    </div>
  );
}
