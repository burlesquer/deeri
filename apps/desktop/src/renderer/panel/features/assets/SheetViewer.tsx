import { useEffect, type ReactNode } from 'react';
import { usePanelHidden } from '../../../shared/hooks/usePanelVisibility';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { useViewerEscape } from './useViewerEscape';
import './assets.css';

/** 확인서를 보는 동안의 패널 창 높이. 종이의 높이(assets.css의 .asset-sheet)가 여기에 맞춰져 있다. */
const VIEWER_HEIGHT = 700;

export interface SheetViewerProps {
  /** 화면 낭독기에 읽어 줄 뷰어 이름 */
  label: string;
  /** 위 막대의 상태 글 */
  state: string;
  /** 상태 글 옆의 버튼들 (다시 그리기, 서명 완료) */
  actions?: ReactNode;
  /** 막대 아래에 머무는 안내 (서명을 받지 못했을 때) */
  notice?: ReactNode;
  /** 확인 창이 떠 있는 동안: Esc는 그 창이 받는다. */
  escapePaused?: boolean;
  onClose: () => void;
  /** 스크롤되는 자리에 놓는 것: 확인서 */
  children: ReactNode;
  /** 스크롤 밖에 두는 것: 확인 창 */
  dialog?: ReactNode;
}

/**
 * 자산 확인서를 보여 주는 덮개. 복후비의 캡처 뷰어와 같은 모양(위에 상태 글과 버튼과 ✕, 아래는 세로 스크롤)이다.
 * 캡처 뷰어와 달리 패널 창을 넓히지 않고 높이만 정해 둔다: 확인서는 창에 맞춰 그려지고, 서명할 때와 볼 때 종이 크기가 같아야 한다.
 */
export function SheetViewer({ label, state, actions, notice, escapePaused = false, onClose, children, dialog }: SheetViewerProps) {
  // 패널을 숨기면 뷰어도 닫는다. 그리던 서명은 남기지 않는다.
  usePanelHidden(onClose);
  useEffect(() => {
    window.deeri.panel.setViewer({ height: VIEWER_HEIGHT, narrow: true });
    return () => window.deeri.panel.setViewer(false);
  }, []);
  useViewerEscape(onClose, escapePaused);

  return (
    <div className="viewer assets-viewer" role="dialog" aria-modal="true" aria-label={label}>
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
