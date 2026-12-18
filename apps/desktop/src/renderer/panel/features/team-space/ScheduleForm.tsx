import { TEAM_SPACE_LIMITS, type ScheduleEntryDto } from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { DateField } from '../../../shared/picker/DateField';
import { PickerArea, PickerCover, PickerGroup } from '../../../shared/picker/PickerGroup';
import { TimeField } from '../../../shared/picker/TimeField';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { isDirty } from '../../../shared/ui/discard-guard';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { FormActions } from '../../../shared/ui/FormActions';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { Switch } from '../../../shared/ui/Switch';
import { TextField } from '../../../shared/ui/TextField';
import {
  emptyScheduleForm,
  scheduleFormFrom,
  scheduleFormResult,
  type ScheduleFormErrors,
  type ScheduleFormValues,
} from './schedule-form';
import { useTeamSpaceRequest } from './team-space-context';
import { cleanLineInput, counterText } from './text-limits';

const TITLE_ID = 'space-schedule-form-title';
const TITLE_MAX = TEAM_SPACE_LIMITS.scheduleTitleMax;

export interface ScheduleFormProps {
  /** 새 일정의 시작일(고른 날) */
  date: string;
  /** 고칠 일정. 없으면 새 일정 */
  current?: ScheduleEntryDto;
  onClose: () => void;
  onSaved: () => void;
}

/** 내 일정 추가·수정. 종일이 꺼져 있을 때만 시간을 받는다. */
export function ScheduleForm({ date, current, onClose, onSaved }: ScheduleFormProps) {
  const [initial] = useState<ScheduleFormValues>(() => (current ? scheduleFormFrom(current) : emptyScheduleForm(date)));
  const [values, setValues] = useState<ScheduleFormValues>(initial);
  const [errors, setErrors] = useState<ScheduleFormErrors>({});
  const { run, busy, error, clearError } = useTeamSpaceRequest();

  const change = (patch: Partial<ScheduleFormValues>): void => {
    setValues((value) => ({ ...value, ...patch }));
    setErrors({});
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const result = scheduleFormResult(values);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    const done = await run(() =>
      current
        ? window.deeri.teamSpace.updateEntry({ id: current.id, entry: result.request })
        : window.deeri.teamSpace.createEntry(result.request),
    );
    if (done) onSaved();
  };

  const close = (): void => {
    clearError();
    onClose();
  };
  const guard = useDiscardGuard({ dirty: isDirty(initial, values), busy, onClose: close });

  return (
    <div className="team-screen">
      <section className="team-head" aria-labelledby={TITLE_ID}>
        <FormTitle title={current ? '일정 수정' : '내 일정 추가'} id={TITLE_ID} level={2} />
        <form className="stack stack-tight" onSubmit={(event) => void submit(event)} noValidate>
          <TextField
            label="내용"
            value={values.title}
            onChange={(text) => change({ title: cleanLineInput(text, TITLE_MAX) })}
            error={errors.title}
            hint={counterText(values.title, TITLE_MAX)}
            maxLength={TITLE_MAX}
            placeholder="예: 연차, 외근 · 판교 고객사"
            disabled={busy}
            autoFocus
          />
          <PickerArea>
            <div className="field-pair">
              <DateField
                label="시작일"
                value={values.startDate}
                onChange={(startDate) => change({ startDate })}
                error={errors.startDate}
                disabled={busy}
              />
              <DateField
                label="종료일 (선택)"
                value={values.endDate}
                min={values.startDate}
                fallback={values.startDate}
                emptyLabel="종료일 없음"
                onChange={(endDate) => change({ endDate })}
                error={errors.endDate}
                disabled={busy}
              />
            </div>
            <PickerCover>
              <Switch
                label="종일"
                description="끄면 시작·종료 시간을 적습니다."
                checked={values.allDay}
                onChange={(allDay) => change({ allDay })}
                disabled={busy}
              />
              {!values.allDay && (
                <PickerGroup className="field-pair">
                  <TimeField
                    label="시작 시간"
                    value={values.startTime}
                    onChange={(startTime) => change({ startTime })}
                    error={errors.startTime}
                    disabled={busy}
                  />
                  <TimeField
                    label="종료 시간"
                    value={values.endTime}
                    fallback={values.startTime}
                    onChange={(endTime) => change({ endTime })}
                    error={errors.endTime}
                    disabled={busy}
                  />
                </PickerGroup>
              )}
              <ErrorNotice error={error} />
              <FormActions onCancel={guard.requestClose} cancelDisabled={busy}>
                <Button type="submit" size="small" variant="primary" busy={busy} busyLabel="저장 중">
                  저장
                </Button>
              </FormActions>
            </PickerCover>
          </PickerArea>
        </form>
        {guard.dialog}
      </section>
    </div>
  );
}
