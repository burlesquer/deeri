import { WEEKLY_REPORT_LIMITS } from '@deeri/shared';
import { Button } from '../../../shared/ui/Button';
import { ErrorNotice } from '../../../shared/ui/ErrorNotice';
import { TextField } from '../../../shared/ui/TextField';
import { LinesField } from './LinesField';
import type { CompileEdit } from './useCompileEdit';

export interface CompileEditorPaneProps {
  edit: CompileEdit;
  /** 글이 들어갈 곳: 「출입 관리」 시트 / 통합 시트 「개발」 */
  sheet: string;
  /** 한 번에 보이는 줄 수 */
  rows: { now: number; next: number };
  hasIssue: boolean;
  /** 글칸 대신 보여 줄 안내 (엑셀에 따로 들어가지 않는 항목). 있으면 쓰는 칸이 없다. */
  note: string | null;
  onPrevious: (() => void) | null;
  /** 정리 완료(글이 있는 항목. 저장하고 다음 항목으로 간다) 또는 그냥 다음. 갈 곳도 할 일도 없으면 null */
  onNext: (() => void) | null;
  nextLabel: string;
}

/** 오른쪽 칸: 엑셀에 들어갈 글을 직접 쓴다. */
export function CompileEditorPane({ edit, sheet, rows, hasIssue, note, onPrevious, onNext, nextLabel }: CompileEditorPaneProps) {
  const { text, busy, change } = edit;

  return (
    <section className="weekly-compile-editor" aria-label="엑셀에 들어갈 글">
      <ErrorNotice error={edit.error} />
      {note !== null || !text ? (
        <p className="welfare-small weekly-prewrap weekly-compile-note">{note}</p>
      ) : (
        <>
          <LinesField
            label={`${sheet} · 이번 주`}
            value={text.now}
            onChange={(now) => change({ now })}
            rows={rows.now}
            maxLength={WEEKLY_REPORT_LIMITS.compileTextMax}
            disabled={busy}
          />
          <LinesField
            label={`${sheet} · 다음 주`}
            value={text.next}
            onChange={(next) => change({ next })}
            rows={rows.next}
            maxLength={WEEKLY_REPORT_LIMITS.compileTextMax}
            disabled={busy}
          />
          {hasIssue && (
            <TextField
              label="특이사항 (선택)"
              value={text.issue}
              onChange={(issue) => change({ issue })}
              maxLength={WEEKLY_REPORT_LIMITS.issueMax}
              disabled={busy}
            />
          )}
        </>
      )}
      <div className="row row-end weekly-compile-actions">
        <Button disabled={busy || onPrevious === null} onClick={() => onPrevious?.()}>
          이전
        </Button>
        <Button variant="primary" busy={busy} busyLabel="저장 중" disabled={onNext === null} onClick={() => onNext?.()}>
          {nextLabel}
        </Button>
      </div>
    </section>
  );
}
