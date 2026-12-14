import { useState, type CSSProperties } from 'react';
import {
  PAST_RELEASES_PAGE_SIZE,
  releaseDateLabel,
  releaseShortDate,
  releaseSummary,
  type PastRelease,
} from '../../../../common/app-update';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
// 게시판 목록과 같은 줄 모양을 쓴다.
import '../welfare/welfare.css';
import '../team-space/team-space.css';
import '../support/support.css';
import './update.css';

export interface ReleaseHistoryProps {
  releases: readonly PastRelease[];
  /** 앱 정보로 돌아간다. */
  onClose: () => void;
}

/**
 * 앱 정보 › 지난 업데이트: 버전마다 한 줄(첫 항목 요약), 한 쪽에 PAST_RELEASES_PAGE_SIZE개.
 * 줄을 누르면 그 버전의 전체 내용이 열린다.
 */
export function ReleaseHistory({ releases, onClose }: ReleaseHistoryProps) {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<PastRelease | null>(null);

  if (open) {
    return (
      <div className="stack stack-tight">
        <FormTitle title={`버전 ${open.version}`} level={2} onBack={() => setOpen(null)} />
        <p className="update-versions">{releaseDateLabel(open.date)}</p>
        <div className="update-notes">
          <p className="update-notes-text">{open.notes}</p>
        </div>
      </div>
    );
  }

  const pageCount = Math.max(1, Math.ceil(releases.length / PAST_RELEASES_PAGE_SIZE));
  const shown = Math.min(page, pageCount);
  const rows = releases.slice((shown - 1) * PAST_RELEASES_PAGE_SIZE, shown * PAST_RELEASES_PAGE_SIZE);
  return (
    <div className="stack stack-tight">
      <FormTitle title="지난 업데이트" level={2} onBack={onClose} backLabel="앱 정보" />
      <section className="welfare-list" aria-label="지난 업데이트">
        <ListHead title={`버전 ${releases.length}개`} />
        <ul className="tx-list" data-paged={pageCount > 1 || undefined} style={{ '--page-rows': PAST_RELEASES_PAGE_SIZE } as CSSProperties}>
          {rows.map((release) => (
            <li className="space-post-item" key={release.version}>
              <button type="button" className="tx space-post-open" title={release.notes} onClick={() => setOpen(release)}>
                <span className="update-history-version">{release.version}</span>
                <span className="tx-merchant">{releaseSummary(release.notes)}</span>
                <span className="support-row-meta">{releaseShortDate(release.date)}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="space-pager-row">
          <Pager page={shown} pageCount={pageCount} onChange={setPage} label="지난 업데이트" />
        </div>
      </section>
    </div>
  );
}
