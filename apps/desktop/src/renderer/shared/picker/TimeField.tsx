import { PickerField, type PickerFieldBaseProps } from './PickerField';
import { parseTimeText } from './time-pick';
import { TimeList } from './TimeList';

const PLACEHOLDER = '선택';
const DEFAULT_START = '09:00';

export interface TimeFieldProps extends PickerFieldBaseProps {
  /** 비어 있을 때 바탕이 되는 시각 */
  fallback?: string;
}

/** 시간 칸: 'HH:MM'을 오전·오후, 시, 분 순서로 고르거나 직접 적는다(1730). PickerGroup 안에 둔다. */
export function TimeField({ fallback, ...field }: TimeFieldProps) {
  return (
    <PickerField
      {...field}
      icon="clock"
      text={field.value}
      placeholder={PLACEHOLDER}
      parse={parseTimeText}
      renderList={(pick) => <TimeList value={field.value} fallback={fallback || DEFAULT_START} onPick={pick} />}
    />
  );
}
