import { PickerGrid } from './PickerGrid';
import { timeCells, type TimeCell } from './time-pick';

const HALF_COLUMNS = 2;
const COLUMNS = 6;

export interface TimeListProps {
  /** 고른 시각. 비었으면 '' */
  value: string;
  /** 비어 있을 때 바탕이 되는 시각 */
  fallback: string;
  /** isDone: 마지막으로 고르는 분까지 골랐는지 */
  onPick: (time: string, isDone: boolean) => void;
}

/** 오전·오후를 먼저 고르고, 시와 분을 고른다. */
export function TimeList({ value, fallback, onPick }: TimeListProps) {
  const { halves, hours, minutes } = timeCells(value, fallback);
  const toCells = (cells: readonly TimeCell[], unit: string, isDone = false) =>
    cells.map((cell) => ({
      key: cell.label,
      label: `${cell.label}${unit}`,
      content: cell.label,
      selected: cell.selected,
      onPick: () => onPick(cell.value, isDone),
    }));
  return (
    <>
      <PickerGrid label="오전·오후" columns={HALF_COLUMNS} cells={toCells(halves, '')} />
      <div className="pick-part">
        <span className="pick-part-name" aria-hidden="true">
          시
        </span>
        <PickerGrid label="시" columns={COLUMNS} cells={toCells(hours, '시')} />
      </div>
      <div className="pick-part">
        <span className="pick-part-name" aria-hidden="true">
          분
        </span>
        <PickerGrid label="분" columns={COLUMNS} cells={toCells(minutes, '분', true)} />
      </div>
    </>
  );
}
