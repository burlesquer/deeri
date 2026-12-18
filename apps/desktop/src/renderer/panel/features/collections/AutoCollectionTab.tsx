import type { AutoCollectionDto, AutoCollectionSettings } from '@deeri/shared';
import { useState } from 'react';
import type { Result } from '../../../../common/result';
import { useFleetingText } from '../../../shared/hooks/useFleetingText';
import type { LoadState } from '../../../shared/hooks/useLoad';
import type { RequestState } from '../../../shared/hooks/useRequest';
import { DateField } from '../../../shared/picker/DateField';
import { PickerArea, PickerCover } from '../../../shared/picker/PickerGroup';
import { TimeField } from '../../../shared/picker/TimeField';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { Notice } from '../../../shared/ui/Notice';
import { SelectField } from '../../../shared/ui/SelectField';
import { Switch } from '../../../shared/ui/Switch';
import { Tabs } from '../../../shared/ui/Tabs';
import { datesFrom } from './deadline';
import {
  autoPeople,
  captureStateOf,
  CYCLE_TABS,
  DEADLINE_DAY_OPTIONS,
  formOf,
  MONTH_DAY_OPTIONS,
  nextLine,
  picksOf,
  toSettings,
  turnedOff,
  WEEKDAY_OPTIONS,
  type AutoForm,
} from './auto-form';
import { LoadGuard } from '../welfare/parts';
import { PeoplePicker } from './PeoplePicker';
import { withPick, type Picks } from './request-people';
import '../welfare/welfare.css';
import './collections.css';

/** 기능마다 다른 글 */
export interface AutoCollectionCopy {
  /** 스위치 아래의 한 줄: 무엇을 취합하는지 */
  description: string;
}

export interface AutoCollectionTabProps {
  /** 지금 설정을 불러온 상태 (기능마다 자기 관문을 거친 useLoad로 불러온다) */
  auto: LoadState<AutoCollectionDto>;
  save(input: AutoCollectionSettings): Promise<Result<AutoCollectionDto>>;
  copy: AutoCollectionCopy;
  /** 저장 요청에 쓸 훅. 권한 오류를 알맞은 화면으로 돌려보내는 일은 이쪽이 맡는다. */
  useAutoRequest: () => RequestState;
}

const OFF_NOTE = '꺼져 있으면 「취합」 화면에서 직접 요청합니다.';
const SAVED_TEXT = '저장했습니다.';
const TURNED_OFF_TEXT = '자동 취합 요청을 껐습니다.';

interface FormProps extends Pick<AutoCollectionTabProps, 'save' | 'copy' | 'useAutoRequest'> {
  auto: AutoCollectionDto;
  onChange: (auto: AutoCollectionDto) => void;
}

/** 보내는 때: 주기에 따라 요일, 날, 날짜 가운데 하나와 시간 */
function SendFields({ form, disabled, onChange }: { form: AutoForm; disabled: boolean; onChange: (form: AutoForm) => void }) {
  const dates = datesFrom(Date.now());
  return (
    <>
      {form.cycle === 'weekly' && (
        <SelectField
          label="보내는 요일"
          value={String(form.weekday)}
          options={WEEKDAY_OPTIONS}
          onChange={(weekday) => onChange({ ...form, weekday: Number(weekday) })}
          disabled={disabled}
        />
      )}
      {form.cycle === 'monthly' && (
        <SelectField
          label="보내는 날"
          value={String(form.monthDay)}
          options={MONTH_DAY_OPTIONS}
          onChange={(monthDay) => onChange({ ...form, monthDay: Number(monthDay) })}
          disabled={disabled}
        />
      )}
      {form.cycle === 'once' && (
        <DateField label="보내는 날" value={form.date} min={dates[0]} onChange={(date) => onChange({ ...form, date })} disabled={disabled} />
      )}
      <TimeField label="시간" value={form.time} onChange={(time) => onChange({ ...form, time })} disabled={disabled} />
    </>
  );
}

function AutoCollectionForm({ auto, save, copy, useAutoRequest, onChange }: FormProps) {
  const [on, setOn] = useState(auto.enabled);
  const [form, setForm] = useState<AutoForm>(() => formOf(auto));
  const [picks, setPicks] = useState<Picks>(() => picksOf(auto));
  const [message, setMessage] = useState<string | null>(null);
  // 다른 화면의 「저장했습니다」처럼 잠시 뒤에 사라진다.
  const [done, setDone] = useFleetingText();
  const saving = useAutoRequest();
  const people = autoPeople(auto.people);
  const stateOf = captureStateOf(auto.people);

  const edit = <T,>(apply: (value: T) => void) => (value: T): void => {
    setMessage(null);
    setDone(null);
    saving.clearError();
    apply(value);
  };

  const send = async (input: AutoCollectionSettings, text: string): Promise<void> => {
    const saved = await saving.run(() => save(input));
    if (!saved) return;
    onChange(saved);
    setOn(saved.enabled);
    setDone(text);
  };

  const toggle = edit((next: boolean) => {
    // 켜는 것은 「저장」을 눌러야 한다. 끄는 것은 바로 끈다: 켜져 있던 것만 서버에 알린다.
    if (next || !auto.enabled) return setOn(next);
    void send(turnedOff(auto), TURNED_OFF_TEXT);
  });

  const submit = (): void => {
    const checked = toSettings(form, people, picks);
    // 앞서 저장했다는 말이 오류 옆에 남지 않게 한다.
    setDone(null);
    if (!checked.ok) return setMessage(checked.message);
    setMessage(null);
    void send(checked.data, SAVED_TEXT);
  };

  const next = nextLine(auto);
  return (
    <div className="stack">
      <Switch label="자동 취합 요청" description={copy.description} checked={on} onChange={toggle} disabled={saving.busy} />
      {!on && <p className="welfare-small">{OFF_NOTE}</p>}
      {!on && <ErrorNotice error={saving.error} />}
      {!on && done && <Notice>{done}</Notice>}
      {on && (
        <>
          <PeoplePicker
            people={people}
            picks={picks}
            ongoing={false}
            disabled={saving.busy}
            onPick={(userIds, picked) => edit(setPicks)(withPick(picks, userIds, picked))}
            stateOf={stateOf}
          />
          <Tabs label="보내는 때" tabs={CYCLE_TABS} value={form.cycle} onChange={edit((cycle) => setForm({ ...form, cycle }))} columns={CYCLE_TABS.length} />
          <PickerArea>
            <div className="field-pair">
              <SendFields form={form} disabled={saving.busy} onChange={edit(setForm)} />
            </div>
            <PickerCover>
              <PickerArea>
                <div className="field-pair">
                  <SelectField
                    label="서명 기한"
                    value={String(form.deadlineDays)}
                    options={DEADLINE_DAY_OPTIONS}
                    onChange={edit((days: string) => setForm({ ...form, deadlineDays: Number(days) }))}
                    disabled={saving.busy}
                  />
                  <TimeField
                    label="시간"
                    value={form.deadlineTime}
                    onChange={edit((deadlineTime: string) => setForm({ ...form, deadlineTime }))}
                    disabled={saving.busy}
                  />
                </div>
                <PickerCover>
                  {message && <Notice tone="error">{message}</Notice>}
                  <ErrorNotice error={saving.error} />
                  {done && <Notice>{done}</Notice>}
                  {/* 다음에 보내는 때는 버튼 옆에 둔다: 줄을 더하면 패널이 넘친다. */}
                  <div className="form-actions">
                    <p className="form-actions-summary">{next}</p>
                    <Button variant="primary" busy={saving.busy} busyLabel="저장 중" onClick={submit}>
                      저장
                    </Button>
                  </div>
                </PickerCover>
              </PickerArea>
            </PickerCover>
          </PickerArea>
        </>
      )}
    </div>
  );
}

/** 관리자 설정의 「취합」 탭: 정한 때마다 취합을 자동으로 요청한다. 세 기능이 같은 화면을 쓴다. */
export function AutoCollectionTab({ auto, save, copy, useAutoRequest }: AutoCollectionTabProps) {
  const { data, loading, error, reload, setData } = auto;
  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && <AutoCollectionForm auto={data} save={save} copy={copy} useAutoRequest={useAutoRequest} onChange={setData} />}
    </LoadGuard>
  );
}
