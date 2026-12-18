import type { ReactNode } from 'react';
import { DateField } from '../../../shared/picker/DateField';
import { PickerArea, PickerCover } from '../../../shared/picker/PickerGroup';
import { TimeField } from '../../../shared/picker/TimeField';
import type { DeadlinePick } from './deadline';

export interface DeadlineFieldsProps {
  pick: DeadlinePick;
  /** 고를 수 있는 날 (KST 날짜). 이른 날부터 빠짐없이 이어진다. */
  dates: readonly string[];
  onChange: (pick: DeadlinePick) => void;
  disabled: boolean;
  /** 칸 아래의 안내. 펼친 창이 덮어서, 알릴 것이 많은 창도 화면을 넘지 않는다. */
  children: ReactNode;
}

/** 서명 기한: 날짜와 시간 */
export function DeadlineFields({ pick, dates, onChange, disabled, children }: DeadlineFieldsProps) {
  return (
    <PickerArea>
      <div className="field-pair">
        <DateField
          label="서명 기한"
          value={pick.date}
          min={dates[0]}
          max={dates.at(-1)}
          onChange={(date) => onChange({ ...pick, date })}
          disabled={disabled}
        />
        <TimeField label="시간" value={pick.time} onChange={(time) => onChange({ ...pick, time })} disabled={disabled} />
      </div>
      <PickerCover>{children}</PickerCover>
    </PickerArea>
  );
}
