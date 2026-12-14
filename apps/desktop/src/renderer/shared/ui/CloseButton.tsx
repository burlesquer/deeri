import { PixelIcon } from '../sprite/PixelIcon';
import { Button } from './Button';
import './ui.css';

const DEFAULT_LABEL = '닫기';
const ICON_SCALE = 2;

export interface CloseButtonProps {
  onClick: () => void;
  /** 읽어 주는 이름과 툴팁. 기본은 "닫기" */
  label?: string;
  /** 요청이 진행 중일 때처럼 닫을 수 없는 동안 */
  disabled?: boolean;
  /** 화면을 덮는 뷰어처럼, 열리자마자 초점을 안으로 옮겨야 할 때 */
  autoFocus?: boolean;
}

/**
 * 덮개(뷰어)와 확인 창을 닫는 작은 정사각형 ✕. 오른쪽 위에 하나만 둔다.
 * 목록으로 돌아가는 데에는 쓰지 않는다: 상세 화면은 왼쪽 위의 「◀ 목록」(BackButton)으로 돌아간다.
 * 입력하는 폼에는 쓰지 않는다: 폼은 아래의 「취소 | 주 동작」(FormActions)으로 그만둔다.
 */
export function CloseButton({ onClick, label = DEFAULT_LABEL, disabled = false, autoFocus = false }: CloseButtonProps) {
  return (
    <Button size="small" className="close-btn" aria-label={label} title={label} onClick={onClick} disabled={disabled} autoFocus={autoFocus}>
      <PixelIcon name="close" scale={ICON_SCALE} />
    </Button>
  );
}
