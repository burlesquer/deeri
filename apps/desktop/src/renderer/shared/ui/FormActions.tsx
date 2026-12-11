import type { ReactNode } from 'react';
import { Button } from './Button';
import './ui.css';

const CANCEL_LABEL = '취소';

export interface FormActionsProps {
  /** 폼을 그만둔다. 보통 useDiscardGuard의 requestClose */
  onCancel: () => void;
  /** 요청이 진행 중이면 그만둘 수 없다. */
  cancelDisabled?: boolean;
  /** 화면을 통째로 차지하는 폼은 normal, 화면 안에 펼친 폼은 small */
  size?: 'normal' | 'small';
  /** 버튼 왼쪽에 두는 요약 (예: 사용 1장) */
  summary?: ReactNode;
  /** 폼의 주 동작 버튼 */
  children: ReactNode;
}

/**
 * 폼 맨 아래의 버튼 줄: 왼쪽에 「취소」, 오른쪽에 주 동작. 확인 창과 같은 순서다.
 * 화면 안에서 펼치는 폼은 닫는 ✕ 대신 이 줄로 그만둔다.
 */
export function FormActions({ onCancel, cancelDisabled = false, size = 'small', summary, children }: FormActionsProps) {
  return (
    <div className="form-actions">
      {summary !== undefined && <div className="form-actions-summary">{summary}</div>}
      <Button size={size} onClick={onCancel} disabled={cancelDisabled}>
        {CANCEL_LABEL}
      </Button>
      {children}
    </div>
  );
}
