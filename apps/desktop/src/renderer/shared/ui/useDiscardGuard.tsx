import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { closeDecision, shouldFormTakeEscape } from './discard-guard';

const DISCARD_TITLE = '입력 취소';
const DISCARD_MESSAGE = '쓰던 내용을 버릴까요? 적은 내용은 저장되지 않습니다.';
const DISCARD_CONFIRM = '버리기';
const DISCARD_CANCEL = '계속 쓰기';

export interface DiscardGuardOptions {
  /** 처음 값에서 달라진 입력이 있는지 */
  dirty: boolean;
  /** 요청이 진행 중이면 그만둘 수 없다. */
  busy?: boolean;
  /** 실제로 폼을 닫는다. */
  onClose: () => void;
  /** false면 Esc를 받지 않는다. 이 폼 위에 다른 화면(고르기 등)이 떠 있어 그쪽이 Esc를 받아야 할 때 */
  enabled?: boolean;
}

export interface DiscardGuard {
  /** 「취소」 버튼과 Esc가 부르는 것: 쓰던 내용이 있으면 한 번 묻는다. */
  requestClose: () => void;
  /** 폼 안 어디에든 그려 두는 확인 창 */
  dialog: ReactNode;
}

/**
 * 화면 안에서 펼친 폼을 그만둘 때의 공통 동작.
 * 「취소」와 Esc가 같은 일을 하고, 쓰던 내용이 있으면 버려도 되는지 묻는다.
 * 폼이 열려 있는 동안의 Esc는 폼이 받아서, 패널 전체가 닫히며 입력이 사라지는 일이 없다.
 */
export function useDiscardGuard({ dirty, busy = false, onClose, enabled = true }: DiscardGuardOptions): DiscardGuard {
  const [asking, setAsking] = useState(false);

  const requestClose = useCallback((): void => {
    const decision = closeDecision({ dirty, busy });
    if (decision === 'confirm') setAsking(true);
    if (decision === 'close') onClose();
  }, [dirty, busy, onClose]);

  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      const context = {
        key: event.key,
        defaultPrevented: event.defaultPrevented,
        isComposing: event.isComposing,
        // 펼친 날짜·시간 목록도 폼보다 먼저 접힌다.
        modalOpen: document.querySelector('dialog[open], .pick-list') !== null,
      };
      if (!shouldFormTakeEscape(context)) return;
      event.preventDefault();
      requestClose();
    };
    // 캡처 단계에서 받아 패널의 Esc 처리기보다 항상 먼저 돈다.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [requestClose, enabled]);

  const dialog = (
    <ConfirmDialog
      open={asking}
      title={DISCARD_TITLE}
      message={DISCARD_MESSAGE}
      confirmLabel={DISCARD_CONFIRM}
      cancelLabel={DISCARD_CANCEL}
      onConfirm={() => {
        setAsking(false);
        onClose();
      }}
      onCancel={() => setAsking(false)}
    />
  );

  return { requestClose, dialog };
}
