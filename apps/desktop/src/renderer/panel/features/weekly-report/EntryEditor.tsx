import {
  WEEKLY_REPORT_LIMITS,
  type WeeklyReportEntryDto,
  type WeeklyReportEntryStatus,
  type WeeklyReportMineDto,
} from '@deeri/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '../../../shared/ui/Button';
import { isDirty } from '../../../shared/ui/discard-guard';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { SelectField } from '../../../shared/ui/SelectField';
import { TextField } from '../../../shared/ui/TextField';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import {
  cleanProgressInput,
  DIRECT_PROJECT,
  initialEntryForm,
  projectChoices,
  validateEntryForm,
  unwrittenProjects,
  type EntryFormErrors,
  type EntryFormValues,
} from './entry-form';
import { LinesField } from './LinesField';
import { useWidePanel } from './useWidePanel';
import { weekLabel } from './week';
import { useWeeklyRequest } from './weekly-context';

const EDITOR_HEIGHT = 740;
const STATUS_CHOICES: readonly { value: WeeklyReportEntryStatus; label: string }[] = [
  { value: 'doing', label: '진행 중' },
  { value: 'done', label: '완료' },
];
/** 글칸에 한 번에 보이는 줄 수. 더 긴 글은 칸 안에서 스크롤한다. */
const TEXT_ROWS = 21;
const DIRECT_PLACEHOLDER = '「직접 입력」을 고르면 열립니다';

export interface EntryEditorProps {
  mine: WeeklyReportMineDto;
  /** 고칠 업무. null이면 새 업무 */
  entry: WeeklyReportEntryDto | null;
  onSaved: (mine: WeeklyReportMineDto) => void;
  onClose: () => void;
}

/** 업무 한 건 쓰기. 글칸이 커서 창을 넓혀 쓰고, 패널을 닫았다 열어도 쓰던 글은 남는다. */
export function EntryEditor({ mine, entry, onSaved, onClose }: EntryEditorProps) {
  useWidePanel(EDITOR_HEIGHT);
  const projects = unwrittenProjects(mine.projects, mine.entries, entry);
  const [initial] = useState<EntryFormValues>(() => initialEntryForm(entry, projects));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<EntryFormErrors>({});
  const saving = useWeeklyRequest();
  const guard = useDiscardGuard({ dirty: isDirty(initial, values), busy: saving.busy, onClose });
  const direct = values.projectId === DIRECT_PROJECT;

  const change = (patch: Partial<EntryFormValues>): void => {
    setValues((current) => ({ ...current, ...patch }));
    setErrors({});
  };

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const checked = validateEntryForm(values);
    setErrors(checked.ok ? {} : checked.errors);
    if (!checked.ok) return;
    const saved = await saving.run(() =>
      entry
        ? window.deeri.weeklyReport.updateEntry({ id: entry.id, entry: checked.data })
        : window.deeri.weeklyReport.createEntry({ week: mine.week.weekStart, entry: checked.data }),
    );
    if (saved) onSaved(saved);
  };

  const title = entry ? '업무 수정' : '업무 추가';
  return (
    <form className="viewer" role="dialog" aria-modal="true" aria-label={title} onSubmit={(event) => void save(event)} noValidate>
      <div className="viewer-bar">
        <p className="viewer-state">
          {title} · {weekLabel(mine.week.weekStart)}
        </p>
        <Button size="small" disabled={saving.busy} onClick={guard.requestClose}>
          취소
        </Button>
        <Button type="submit" size="small" variant="primary" busy={saving.busy} busyLabel="저장 중">
          저장
        </Button>
      </div>
      <div className="weekly-editor">
        <ErrorNotice error={saving.error} />
        <div className="weekly-editor-top">
          <SelectField
            label="프로젝트"
            value={values.projectId}
            options={projectChoices(projects)}
            onChange={(projectId) => change({ projectId })}
            error={errors.projectId}
            disabled={saving.busy}
            autoFocus
          />
          <TextField
            label="직접 입력"
            value={direct ? values.projectName : ''}
            onChange={(projectName) => change({ projectName })}
            error={errors.projectName}
            placeholder={direct ? '프로젝트 이름' : DIRECT_PLACEHOLDER}
            maxLength={WEEKLY_REPORT_LIMITS.projectNameMax}
            disabled={saving.busy || !direct}
          />
          <SelectField
            label="상태"
            value={values.status}
            options={STATUS_CHOICES}
            onChange={(status) => change({ status: status === 'done' ? 'done' : 'doing' })}
            disabled={saving.busy}
          />
          <TextField
            label="진행률 % (선택)"
            value={values.progress}
            onChange={(progress) => change({ progress: cleanProgressInput(progress) })}
            error={errors.progress}
            inputMode="numeric"
            disabled={saving.busy}
          />
        </div>
        <div className="weekly-editor-texts">
          <LinesField
            label="이번 주 한 일"
            value={values.now}
            onChange={(now) => change({ now })}
            rows={TEXT_ROWS}
            maxLength={WEEKLY_REPORT_LIMITS.entryTextMax}
            error={errors.now}
            disabled={saving.busy}
          />
          <LinesField
            label="다음 주 할 일"
            value={values.next}
            onChange={(next) => change({ next })}
            rows={TEXT_ROWS}
            maxLength={WEEKLY_REPORT_LIMITS.entryTextMax}
            error={errors.next}
            disabled={saving.busy}
          />
        </div>
        <TextField
          label="특이사항 (선택)"
          value={values.issue}
          onChange={(issue) => change({ issue })}
          error={errors.issue}
          maxLength={WEEKLY_REPORT_LIMITS.issueMax}
          disabled={saving.busy}
        />
      </div>
      {guard.dialog}
    </form>
  );
}
