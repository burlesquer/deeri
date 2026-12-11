import { PARKING_LIMITS, type ParkingRequestDto } from '@deeri/shared';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { TextField } from '../../../shared/ui/TextField';
import { adminRequestTitle, lengthHint, validateReject } from './parking-view';
import type { ClientError } from '../../../../common/result';
import { runForOutcome, useParkingRequest, type ParkingScope } from './useParking';

const REASON_NOTE = '반려 사유는 신청자의 「내 신청」에 그대로 보입니다.';

export interface RejectDialogProps {
  scope: ParkingScope;
  /** 반려할 신청. null이면 닫혀 있다. */
  request: ParkingRequestDto | null;
  onRejected: () => void;
  /** 반려가 실패했다: 그사이 '적용 중'이 됐을 수 있으니 목록을 새로 받게 한다. */
  onFailed: (error: ClientError | null) => void;
  onClose: () => void;
}

/** 반려 창. 사유를 꼭 적어야 한다. 아이파킹에는 아무것도 보내지 않는다. */
export function RejectDialog({ scope, request, onRejected, onFailed, onClose }: RejectDialogProps) {
  const rejecting = useParkingRequest(scope);
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  // 다른 신청을 열면 앞서 적던 사유를 지운다.
  const requestId = request?.id ?? null;
  useEffect(() => {
    setReason('');
    setInvalid(null);
  }, [requestId]);

  const reject = async (): Promise<void> => {
    if (!request) return;
    const checked = validateReject(request.id, reason);
    if (!checked.ok) return setInvalid(checked.message);
    const outcome = await runForOutcome(rejecting, () => window.deeri.parking.reject(checked.input));
    if (outcome.data) onRejected();
    else onFailed(outcome.error);
  };

  return (
    <ConfirmDialog
      open={request !== null}
      title="신청을 반려할까요?"
      confirmLabel="반려"
      busy={rejecting.busy}
      confirmDisabled={reason.trim() === ''}
      error={rejecting.error?.message ?? null}
      onConfirm={() => void reject()}
      onCancel={() => {
        rejecting.clearError();
        onClose();
      }}
    >
      {request && (
        <>
          <p className="mp-small">{adminRequestTitle(request)}</p>
          <TextField
            label="반려 사유"
            value={reason}
            onChange={(value) => {
              setReason(value);
              setInvalid(null);
            }}
            maxLength={PARKING_LIMITS.rejectReasonMax}
            error={invalid}
            hint={`${lengthHint(reason, PARKING_LIMITS.rejectReasonMax)} · ${REASON_NOTE}`}
            disabled={rejecting.busy}
            required
          />
        </>
      )}
    </ConfirmDialog>
  );
}
