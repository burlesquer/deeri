import type { WeeklyReportEntryDto } from '@deeri/shared';
import { useId, useMemo, useState } from 'react';
import { paginate } from '../../../shared/paginate';
import { Button } from '../../../shared/ui/Button';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { useModalDialog } from '../../../shared/ui/useModalDialog';
import { entryStatusText } from './entry-rows';
import { paginateText } from './text-pages';
import './weekly-report.css';

const SECTION_LABELS = { now: '이번 주 한 일', next: '다음 주 할 일', issue: '특이사항' } as const;
type SectionKey = keyof typeof SECTION_LABELS;
const SECTIONS: readonly SectionKey[] = ['now', 'next', 'issue'];

/** 글 상자 안쪽의 폭과 한 쪽의 높이. 좁은 패널(460)에서도 들어가는 값이다. (.weekly-detail과 맞춘다) */
const DETAIL_BOX = { width: 336, height: 400 };
const WIDE_DETAIL_BOX = { width: 396, height: 400 };
/** 상자 하나의 이름, 테두리와 안쪽 여백, 다음 상자와의 간격 */
const SECTION_OVERHEAD = 54;

export interface EntryDetailDialogProps {
  entry: WeeklyReportEntryDto;
  title: string;
  /** 넓은 창(현황)에서 여는지 */
  wide?: boolean;
  onClose: () => void;
}

/** 업무 한 건의 전체 내용. 보기만 한다. 길면 쪽으로 나눈다. */
export function EntryDetailDialog({ entry, title, wide = false, onClose }: EntryDetailDialogProps) {
  const { dialogRef, bodyRef } = useModalDialog(true);
  const titleId = useId();
  const [page, setPage] = useState(1);
  const pages = useMemo(
    () =>
      paginateText(
        SECTIONS.map((key) => ({ key, text: entry[key], overhead: SECTION_OVERHEAD })),
        wide ? WIDE_DETAIL_BOX : DETAIL_BOX,
      ),
    [entry, wide],
  );
  const paged = paginate(pages, page, 1);

  return (
    <dialog
      ref={dialogRef}
      className="dialog weekly-detail"
      data-wide={wide || undefined}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-body" ref={bodyRef}>
        <h2 className="dialog-title" id={titleId}>
          {title}
        </h2>
        <ListHead title={entryStatusText(entry)}>
          <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="업무 내용" />
        </ListHead>
        {(paged.items[0] ?? []).map((part) => (
          <section key={part.key} className="weekly-detail-section">
            <h3 className="field-label">{SECTION_LABELS[part.key as SectionKey]}</h3>
            <p className="weekly-text weekly-detail-text">{part.text}</p>
          </section>
        ))}
        <div className="dialog-actions">
          <Button onClick={onClose} autoFocus>
            닫기
          </Button>
        </div>
      </div>
    </dialog>
  );
}
