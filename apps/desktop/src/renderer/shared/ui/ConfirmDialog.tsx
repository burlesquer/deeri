import { useId, type ReactNode } from "react";
import { Button } from "./Button";
import { useModalDialog } from "./useModalDialog";
import "./ui.css";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** 없으면 문구 없이 내용만 보여 준다. */
  message?: string;
  confirmLabel: string;
  /** 그만두는 버튼의 이름. 기본은 "취소" */
  cancelLabel?: string;
  /** 처리하는 중. 시작한 일은 멈출 수 없으므로 그동안 취소 버튼을 숨긴다. */
  busy?: boolean;
  /** 확인 전에 골라야 할 것이 남았으면 true */
  confirmDisabled?: boolean;
  /** 문구와 버튼 사이에 넣는 내용 (예: 고르는 목록) */
  children?: ReactNode;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 앱 안에서 띄우는 확인 창. 네이티브 dialog 요소라 포커스가 안에 갇히고 Esc로 닫힌다. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const {
    open,
    title,
    message,
    confirmLabel,
    cancelLabel = "취소",
    busy = false,
    confirmDisabled = false,
    children,
    error,
    onConfirm,
    onCancel,
  } = props;
  // 모달로 여닫고, 열려 있는 동안 필요한 창 높이를 알린다.
  const { dialogRef, bodyRef } = useModalDialog(open);
  const titleId = useId();
  const messageId = useId();

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby={titleId}
      aria-describedby={message ? messageId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <div className="dialog-body" ref={bodyRef}>
        <h2 className="dialog-title" id={titleId}>
          {title}
        </h2>
        {message && (
          <p className="dialog-message" id={messageId}>
            {message}
          </p>
        )}
        {children}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {!busy && (
            <Button onClick={onCancel} autoFocus>
              {cancelLabel}
            </Button>
          )}
          <Button
            variant="primary"
            onClick={onConfirm}
            busy={busy}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
