import { WHY, whyProps } from '../../why';
import { useEffect, useState } from 'react';
import {
  EMPTY_LINE,
  LEAVE_KINDS,
  MAILPLUG_LIMITS,
  mailplugApplySchema,
  type LeaveKind,
  type MailplugAnnual,
  type MailplugApplyInput,
  type MailplugForm,
  type MailplugLine,
  type MailplugPerson,
} from '../../../../common/mailplug';
import { estimateSpendSec, formatAmount, leaveLabel, periodLabel } from '../../../../common/mailplug-leave';
import { yearsBetween } from '../../../../common/rest-days';
import { useHolidays } from '../../../shared/hooks/useHolidays';
import { fieldErrors } from '../../../../common/validation';
import { DateField } from '../../../shared/picker/DateField';
import { PickerArea, PickerCover } from '../../../shared/picker/PickerGroup';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { ListHead } from '../../../shared/ui/ListHead';
import { SelectField } from '../../../shared/ui/SelectField';
import { Notice } from '../../../shared/ui/Notice';
import { TextField } from '../../../shared/ui/TextField';
import type { Navigate } from '../../router';
import { kstToday } from '../welfare/dates';
import { lineSummary } from './leave-view';
import { LineBox, LinePicker } from './LinePicker';
import { useMailplugRequest } from './useMailplug';

const KIND_TITLES: Readonly<Record<LeaveKind, string>> = { full: '종일', am: '반차 · 오전', pm: '반차 · 오후' };
const FIELD_NAMES = ['from', 'to', 'reason', 'approvers', 'references'] as const;
const NO_FORMS_MESSAGE = '신청할 수 있는 휴가 종류가 없습니다.';
const SUBMIT_NOTE = '신청하면 메일플러그에 바로 올라갑니다. 30초쯤 걸릴 수 있습니다.';
const LINE_SAVED_NOTICE = '결재선을 저장했습니다.';

export interface LeaveFormProps {
  navigate: Navigate;
  annual: MailplugAnnual | null;
  /** 고를 수 있는 휴가 종류. 첫 번째가 처음 골라져 있다. */
  forms: readonly MailplugForm[];
  onClose: () => void;
  /** 신청이 끝났다. */
  onDone: () => void;
}

/** 새 신청: 구분, 날짜, 사유, 결재선을 정해 메일플러그에 올린다. */
export function LeaveForm({ navigate, annual, forms, onClose, onDone }: LeaveFormProps) {
  const today = kstToday();
  const [formId, setFormId] = useState<number | null>(forms[0]?.id ?? null);
  const form = forms.find((entry) => entry.id === formId) ?? null;
  const [kind, setKind] = useState<LeaveKind>('full');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState('');
  const [line, setLine] = useState<MailplugLine>(EMPTY_LINE);
  const [saved, setSaved] = useState<MailplugLine | null>(null);
  const [people, setPeople] = useState<readonly MailplugPerson[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** 칸마다 그 아래에 보여 줄 말 */
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lineNotice, setLineNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<MailplugApplyInput | null>(null);
  const applying = useMailplugRequest(navigate);
  const lining = useMailplugRequest(navigate);
  const runLine = lining.run;

  // 저장해 둔 결재선이 있으면 처음부터 채워 둔다.
  useEffect(() => {
    void runLine(() => window.deeri.mailplug.line()).then((stored) => {
      if (!stored) return;
      setSaved(stored);
      setLine((current) => (current === EMPTY_LINE ? stored : current));
    });
  }, [runLine]);

  const half = kind !== 'full';
  const lastDay = half ? from : to;
  // 공휴일을 받아 두었으면 그날도 빼고 어림한다. 받지 못했으면 주말만 뺀다.
  const holidays = useHolidays(yearsBetween(from, lastDay));
  const spendSec = estimateSpendSec(kind, from, lastDay, holidays);
  // 연차에서 깎이는 종류일 때만 남는 연차를 보여 준다.
  const restSec = annual && form?.annual ? annual.remainSec - spendSec : null;

  const chooseForm = (value: string): void => {
    const next = forms.find((entry) => String(entry.id) === value) ?? null;
    setFormId(next?.id ?? null);
    // 반차가 안 되는 종류로 바꾸면 종일로 돌린다.
    if (next && !next.half) setKind('full');
  };

  const openPicker = async (): Promise<void> => {
    setLineNotice(null);
    const loaded = people ?? (await runLine(() => window.deeri.mailplug.people()));
    if (!loaded) return;
    setPeople(loaded);
    setPicking(true);
  };

  const saveLine = async (): Promise<void> => {
    const stored = await runLine(() => window.deeri.mailplug.saveLine(line));
    if (!stored) return;
    setSaved(stored);
    setLineNotice(LINE_SAVED_NOTICE);
  };

  const review = (): void => {
    if (!form) return setProblem(NO_FORMS_MESSAGE);
    const input = { formId: form.id, kind, from, to: lastDay, reason: reason.trim(), approvers: [...line.approvers], references: [...line.references] };
    const invalid = fieldErrors(mailplugApplySchema, input);
    const known = FIELD_NAMES.some((name) => name in invalid);
    setErrors(invalid);
    // 어느 칸의 것도 아닌 문제만 폼 아래에 한 줄로 보인다.
    setProblem(known ? null : (Object.values(invalid)[0] ?? null));
    if (Object.keys(invalid).length === 0) setConfirming(input);
  };

  const submit = async (): Promise<void> => {
    if (!confirming) return;
    const done = await applying.run(() => window.deeri.mailplug.apply(confirming));
    if (done) onDone();
  };

  // 사유를 적었으면 쓰던 내용이 있는 것이다(결재선은 저장해 둔 것이 저절로 채워지므로 세지 않는다). 결재선을 고르는 동안의 Esc는 그 화면이 받는다.
  const guard = useDiscardGuard({ dirty: reason !== '', busy: applying.busy, onClose, enabled: !(picking && people) });

  if (picking && people) {
    return <LinePicker line={line} people={people} onChange={setLine} onClose={() => setPicking(false)} />;
  }

  return (
    <div className="stack stack-tight">
      <FormTitle title="새 신청" level={2} />
      <SelectField
        label="종류"
        value={formId === null ? '' : String(formId)}
        options={forms.map((entry) => ({ value: String(entry.id), label: entry.name }))}
        onChange={chooseForm}
      />
      <div className="field">
        <span className="field-label">구분</span>
        <div className="tabs" role="group" aria-label="구분" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          {LEAVE_KINDS.map((entry) => (
            <button
              type="button"
              className="tab"
              key={entry}
              aria-selected={entry === kind}
              aria-pressed={entry === kind}
              {...whyProps(entry !== 'full' && form?.half === false, WHY.leaveFullOnly)}
              onClick={() => setKind(entry)}
            >
              {KIND_TITLES[entry]}
            </button>
          ))}
        </div>
      </div>
      <PickerArea>
        <div className="field-pair">
          <DateField
            label={half ? '날짜' : '시작일'}
            value={from}
            onChange={(value) => {
              setFrom(value);
              if (value > to) setTo(value);
            }}
            error={errors['from']}
          />
          {!half && <DateField label="마지막일" value={to} min={from} onChange={setTo} error={errors['to']} />}
        </div>
        <PickerCover>
          <TextField
            label="사유"
            value={reason}
            onChange={setReason}
            maxLength={MAILPLUG_LIMITS.reasonMax}
            hint={`${reason.length} / ${MAILPLUG_LIMITS.reasonMax}`}
            error={errors['reason']}
            autoComplete="off"
          />
          <section className="stack stack-tight" aria-label="결재선">
            <ListHead title={lineSummary(line)}>
              <Button size="small" busy={lining.busy && !picking} busyLabel="불러오는 중" onClick={() => void openPicker()}>
                고르기
              </Button>
            </ListHead>
            <LineBox line={line} />
            {(errors['approvers'] ?? errors['references']) && (
              <p className="field-error" role="alert">
                {errors['approvers'] ?? errors['references']}
              </p>
            )}
            <div className="verify-actions">
              <p className="verify-stored">{saved ? '저장한 결재선 있음' : '저장한 결재선 없음'}</p>
              <Button size="small" disabled={!saved || saved.approvers.length + saved.references.length === 0} onClick={() => saved && setLine(saved)}>
                불러오기
              </Button>
              <Button size="small" disabled={lining.busy} onClick={() => void saveLine()}>
                결재선 저장
              </Button>
            </div>
            {lineNotice && <Notice>{lineNotice}</Notice>}
            <ErrorNotice error={lining.error} />
          </section>
          {problem && <Notice tone="error">{problem}</Notice>}
          <div className="verify-actions mp-submit">
            <p className="mp-small">
              사용 {formatAmount(spendSec)}
              {restSec !== null && ` · 신청 후 남는 연차 ${formatAmount(restSec)}`}
            </p>
            <Button onClick={guard.requestClose} disabled={applying.busy}>
              취소
            </Button>
            <Button variant="primary" onClick={review}>
              신청
            </Button>
          </div>
        </PickerCover>
      </PickerArea>
      <ConfirmDialog
        open={confirming !== null}
        title="이대로 신청할까요?"
        confirmLabel="신청"
        busy={applying.busy}
        error={applying.error?.message ?? null}
        onConfirm={() => void submit()}
        onCancel={() => {
          setConfirming(null);
          applying.clearError();
        }}
      >
        {confirming && (
          <ul className="verify-details-list welfare-small">
            <li>
              <span>
                {leaveLabel(form?.name ?? '휴가', confirming.kind)} · {periodLabel(confirming.from, confirming.to)}
              </span>
            </li>
            <li>
              <span>결재 {confirming.approvers.map((person) => person.name).join(' → ')}</span>
            </li>
            <li>
              <span>{SUBMIT_NOTE}</span>
            </li>
          </ul>
        )}
      </ConfirmDialog>
      {guard.dialog}
    </div>
  );
}
