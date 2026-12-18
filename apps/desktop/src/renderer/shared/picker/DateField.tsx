import { kstToday } from '../../../common/asana-time';
import { DateList } from './DateList';
import { dateText, parseDateText, startDate, type DateRange } from './date-pick';
import { PickerField, type PickerFieldBaseProps } from './PickerField';

const PLACEHOLDER = '선택';

export interface DateFieldProps extends PickerFieldBaseProps, DateRange {
  /** 비어 있을 때 펼쳐서 보일 날. 기본은 오늘 */
  fallback?: string;
  /** 비울 수 있는 칸이면 비우는 버튼의 이름 (예: 종료일 없음) */
  emptyLabel?: string;
}

/** 날짜 칸: 'YYYY-MM-DD'를 달력에서 고르거나 직접 적는다(12/22, 1222). PickerGroup 안에 둔다. */
export function DateField({ min, max, fallback, emptyLabel, ...field }: DateFieldProps) {
  const { value } = field;
  const today = kstToday();
  const range = { min, max };
  const start = startDate(value, fallback || today, range);

  const parse = (text: string): string | null => {
    if (emptyLabel && text.trim() === '') return '';
    return parseDateText(text, start, range);
  };

  return (
    <PickerField
      {...field}
      icon="cal"
      text={dateText(value, today)}
      placeholder={emptyLabel ?? PLACEHOLDER}
      parse={parse}
      renderList={(pick) => (
        <>
          {/* 펼친 채로 날짜를 적으면 그 달로 옮겨 간다. */}
          <DateList key={start} value={value} start={start} today={today} range={range} onPick={(date) => pick(date, true)} />
          {emptyLabel && (
            <button type="button" className="pick-cell pick-empty" aria-pressed={value === ''} onClick={() => pick('', true)}>
              {emptyLabel}
            </button>
          )}
        </>
      )}
    />
  );
}
