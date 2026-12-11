import { useState } from 'react';
import type { AsanaAccountView } from '../../../../common/asana';
import { useRequest } from '../../../shared/hooks/useRequest';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';

const UNLINK_LABEL = '인증 해제';
const UNLINK_TITLE = '아사나 인증을 해제할까요?';
const UNLINK_EFFECTS = [
  '이 PC에 저장한 아사나 토큰을 지웁니다.',
  '회의실 예약 메뉴가 다시 잠깁니다. 이미 한 예약은 그대로 남습니다.',
  '토큰은 아사나에서 계속 쓸 수 있는 상태입니다. 개발자 콘솔에서도 지워 주세요.',
] as const;

interface AsanaUnlinkProps {
  /** 해제한 뒤의 계정(등록 전 상태)을 화면에 넘긴다. */
  onUnlinked: (account: AsanaAccountView) => void;
}

/**
 * 인증 해제 버튼과 확인 창. 지우는 것은 이 PC의 토큰뿐이다:
 * 아사나에 있는 토큰은 그대로라서, 개발자 콘솔에서도 지우라고 확인 창이 알려 준다.
 */
export function AsanaUnlink({ onUnlinked }: AsanaUnlinkProps) {
  const [open, setOpen] = useState(false);
  const unlinking = useRequest();

  const close = (): void => {
    setOpen(false);
    unlinking.clearError();
  };

  const confirm = async (): Promise<void> => {
    const result = await unlinking.run(() => window.deeri.asana.unlink());
    if (!result) return;
    setOpen(false);
    onUnlinked(result);
  };

  return (
    <>
      <Button size="small" onClick={() => setOpen(true)}>
        {UNLINK_LABEL}
      </Button>
      <ConfirmDialog
        open={open}
        title={UNLINK_TITLE}
        confirmLabel={UNLINK_LABEL}
        busy={unlinking.busy}
        error={unlinking.error?.message ?? null}
        onConfirm={() => void confirm()}
        onCancel={close}
      >
        <ul className="verify-details-list welfare-small">
          {UNLINK_EFFECTS.map((line) => (
            <li key={line}>
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </>
  );
}
