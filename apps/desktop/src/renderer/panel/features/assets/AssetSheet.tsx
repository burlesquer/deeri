import type { AssetDto } from '@deeri/shared';
import type { ReactNode } from 'react';
import { sheetClosing, sheetRows, SHEET_TITLE } from './sheet';
// 작은 목록 줄과 오른쪽 상태 글씨는 복리후생비의 것을 쓴다.
import '../welfare/welfare.css';
import '../welfare/welfare-manage.css';
import './assets.css';

export interface AssetSheetProps {
  /** 제목 아래 한 줄: 팀 · 서명하는 사람 · 취합 */
  byline: string;
  /** 확인서에 그릴 자산 모두 (쪽으로 나누지 않는다: 긴 목록은 뷰어가 스크롤한다) */
  assets: readonly AssetDto[];
  /** 서명을 받는 중인지: 종이 가장자리에 점선을 두른다. */
  signing?: boolean;
  /** 종이 전체를 덮는 서명 면 */
  children?: ReactNode;
}

/**
 * 자산 확인서: 캡처 대신 종이처럼 까는 자산 목록. 서명 면(children)이 이 종이 전체를 덮는다.
 * 서명할 때와 볼 때 꼭 같은 자리에 그려져야 하므로(획은 종이에 대한 비율이다) 모든 줄의 높이가 정해져 있고 글은 줄바꿈하지 않는다.
 */
export function AssetSheet({ byline, assets, signing = false, children }: AssetSheetProps) {
  const rows = sheetRows(assets);

  return (
    <div className="viewer-sheet asset-sheet" data-signing={signing || undefined}>
      <h2 className="asset-sheet-title">{SHEET_TITLE}</h2>
      <p className="asset-sheet-line" title={byline}>
        {byline}
      </p>
      <ul className="tx-list asset-sheet-list" aria-label="자산 목록">
        {rows.length === 0 && <li className="tx tx-empty">적어 둔 자산이 없습니다.</li>}
        {rows.map((row) => (
          <li className="tx" key={row.key}>
            <span className="tx-date asset-sheet-category">{row.category}</span>
            <span className="tx-merchant">{row.code}</span>
            <span className="ledger-state asset-sheet-detail">{row.detail}</span>
          </li>
        ))}
      </ul>
      <p className="asset-sheet-line">{sheetClosing(rows.length)}</p>
      {children}
    </div>
  );
}
