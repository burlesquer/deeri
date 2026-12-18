import type { WeeklyReportEntryDto } from '@deeri/shared';
import type { ReactNode } from 'react';
import { usePanelHidden } from '../../../shared/hooks/usePanelVisibility';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { useViewerEscape } from '../assets/useViewerEscape';
import { DIRECT_LABEL, entryStatusText } from './entry-rows';
import { useWidePanel } from './useWidePanel';
import { fullWeekLabel } from './week';
import '../welfare/welfare.css';
import './weekly-report.css';

const VIEWER_HEIGHT = 740;
const COLUMNS = ['프로젝트', '이번 주 한 일', '상태', '다음 주 할 일', '특이사항'] as const;

export interface ReportSheetProps {
  /** 팀 · 쓴 사람 */
  byline: string;
  weekStart: string;
  entries: readonly WeeklyReportEntryDto[];
  /** 서명을 받는 중인지: 종이 가장자리에 점선을 두른다. */
  signing?: boolean;
  /** 종이 전체를 덮는 서명 면 */
  children?: ReactNode;
}

/**
 * 한 사람의 주간보고서 한 장. 서명 면(children)이 종이 전체를 덮는다.
 * 획은 종이에 대한 비율로 저장되므로, 서명할 때와 볼 때 같은 폭과 같은 내용으로 그려져야 한다.
 */
export function ReportSheet({ byline, weekStart, entries, signing = false, children }: ReportSheetProps) {
  return (
    <div className="viewer-sheet weekly-sheet" data-signing={signing || undefined}>
      <h2 className="weekly-sheet-title">주간보고서</h2>
      <p className="welfare-small">
        {byline} · {fullWeekLabel(weekStart)}
      </p>
      <table className="weekly-table">
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.length === 0 && (
            <tr>
              <td colSpan={COLUMNS.length}>적은 업무가 없습니다.</td>
            </tr>
          )}
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td>
                {entry.projectName}
                {entry.projectId === null && `\n${DIRECT_LABEL}`}
              </td>
              <td>{entry.now}</td>
              <td>{entryStatusText(entry).replace(/ (\d+%)$/, '\n$1')}</td>
              <td>{entry.next}</td>
              <td>{entry.issue}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="welfare-small">위 내용으로 주간보고를 제출합니다.</p>
      {children}
    </div>
  );
}

export interface ReportViewerProps {
  /** 화면 낭독기에 읽어 줄 뷰어 이름 */
  label: string;
  /** 위 막대의 상태 글 */
  state: string;
  actions?: ReactNode;
  /** 막대 아래에 머무는 안내 (서명을 받지 못했을 때) */
  notice?: ReactNode;
  /** 확인 창이 떠 있는 동안: Esc는 그 창이 받는다. */
  escapePaused?: boolean;
  onClose: () => void;
  children: ReactNode;
  /** 스크롤 밖에 두는 것: 확인 창 */
  dialog?: ReactNode;
}

/** 보고서를 크게 보여 주는 덮개. 창을 넓혀 쓰고, 패널을 숨기면 닫힌다(그리던 서명은 남기지 않는다). */
export function ReportViewer({ label, state, actions, notice, escapePaused = false, onClose, children, dialog }: ReportViewerProps) {
  useWidePanel(VIEWER_HEIGHT);
  usePanelHidden(onClose);
  useViewerEscape(onClose, escapePaused);

  return (
    <div className="viewer weekly-viewer" role="dialog" aria-modal="true" aria-label={label}>
      <div className="viewer-bar">
        <p className="viewer-state" role="status">
          {state}
        </p>
        {actions}
        <CloseButton onClick={onClose} autoFocus />
      </div>
      {notice && <div className="viewer-notice">{notice}</div>}
      <div className="viewer-scroll">{children}</div>
      {dialog}
    </div>
  );
}
