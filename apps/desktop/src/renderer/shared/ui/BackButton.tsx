import { PixelIcon } from '../sprite/PixelIcon';
import { Button } from './Button';
import './ui.css';

const DEFAULT_LABEL = '목록';
/** 쪽 이동의 화살표와 같은 크기(8px) */
const ARROW_SCALE = 1;

export interface BackButtonProps {
  onClick: () => void;
  /** 돌아갈 곳의 이름. 기본은 "목록" */
  label?: string;
  /** 요청이 진행 중일 때처럼 떠날 수 없는 동안 */
  disabled?: boolean;
}

/**
 * 상세 화면에서 한 단계 위(목록)로 돌아가는 「◀ 목록」. 화면 왼쪽 위에 하나만 둔다.
 * ✕는 창과 덮개를 닫는 데에만 쓴다(CloseButton): 창 제목 띠의 ✕ 바로 아래에 뜻이 다른 ✕가 겹치지 않게 한다.
 */
export function BackButton({ onClick, label = DEFAULT_LABEL, disabled = false }: BackButtonProps) {
  return (
    <Button size="small" className="back-btn" onClick={onClick} disabled={disabled}>
      <PixelIcon name="prev" scale={ARROW_SCALE} />
      {label}
    </Button>
  );
}
