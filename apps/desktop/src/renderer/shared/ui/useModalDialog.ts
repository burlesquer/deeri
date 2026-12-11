import { useEffect, useId, useRef, type RefObject } from 'react';
import { announceDialogHeight } from './dialog-height';

export interface ModalDialogRefs {
  /** 네이티브 dialog 요소 */
  dialogRef: RefObject<HTMLDialogElement | null>;
  /** 높이를 재는 내용 상자(dialog 바로 안쪽) */
  bodyRef: RefObject<HTMLDivElement | null>;
}

/**
 * 앱 안에서 띄우는 창(확인 창, 팀원 정보)의 공통 동작.
 * 네이티브 dialog를 모달로 여닫고, 열려 있는 동안 내용 높이가 바뀔 때마다(오류 문구, 목록) 필요한 창 높이를 알린다.
 */
export function useModalDialog(open: boolean): ModalDialogRefs {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // 창이 겹쳐 열릴 수 있어, 높이는 창마다 따로 알린다.
  const heightId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const body = bodyRef.current;
    if (!open || !dialog || !body) return;
    const announce = (): void => {
      const style = getComputedStyle(dialog);
      const frame =
        parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + (dialog.offsetHeight - dialog.clientHeight);
      announceDialogHeight(body.offsetHeight + frame, heightId);
    };
    const observer = new ResizeObserver(announce);
    observer.observe(body);
    announce();
    return () => {
      observer.disconnect();
      announceDialogHeight(0, heightId);
    };
  }, [open, heightId]);

  return { dialogRef, bodyRef };
}
