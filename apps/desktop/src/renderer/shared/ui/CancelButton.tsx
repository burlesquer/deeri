import { Button } from './Button';
import { useDiscardGuard } from './useDiscardGuard';

const CANCEL_LABEL = '취소';

export interface CancelButtonProps {
  /** 처음 값에서 달라진 입력이 있는지 */
  dirty: boolean;
  /** 요청이 진행 중이면 그만둘 수 없다. */
  busy?: boolean;
  size?: 'normal' | 'small';
  /** 실제로 폼을 닫는다. */
  onCancel: () => void;
}

/**
 * 주 동작 왼쪽에 두는 「취소」. 쓰던 내용이 있으면 버려도 되는지 묻고, 이 버튼이 떠 있는 동안의 Esc도 같은 일을 한다.
 * 그만둘 수 있을 때만 그리는 폼(재인증처럼)에서 훅 대신 쓴다.
 */
export function CancelButton({ dirty, busy = false, size = 'normal', onCancel }: CancelButtonProps) {
  const guard = useDiscardGuard({ dirty, busy, onClose: onCancel });
  return (
    <>
      <Button size={size} onClick={guard.requestClose} disabled={busy}>
        {CANCEL_LABEL}
      </Button>
      {guard.dialog}
    </>
  );
}
