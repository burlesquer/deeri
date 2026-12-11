import type { ParkingRequestDto } from '@deeri/shared';
import type { ClientError } from '../../../../common/result';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { REVOKE_EFFECTS, REVOKE_LABEL, revokeSentence } from './parking-view';
import { runForOutcome, useParkingRequest, type ParkingScope } from './useParking';

export interface RevokeDialogProps {
  scope: ParkingScope;
  /** 적용을 취소할 승인된 신청. null이면 닫혀 있다. */
  request: ParkingRequestDto | null;
  /** 취소됐다. 바뀐 신청을 함께 넘긴다. */
  onRevoked: (request: ParkingRequestDto) => void;
  /** 취소가 실패했다: 신청이 '취소 중'으로 남았을 수 있으니 목록을 새로 받게 한다. */
  onFailed: (error: ClientError | null) => void;
  /** 실패한 뒤 신청의 상태를 다시 받는 동안에는 다시 취소할 수 없다. */
  locked: boolean;
  onClose: () => void;
}

/**
 * 적용 취소 확인 창. 주차 관리자의 이 PC가 아이파킹에서 신청한 개수만큼 할인권을 취소하고 취소됨으로 남긴다.
 * 아이파킹을 다녀오느라 시간이 걸릴 수 있어, 시작하면 끝날 때까지 닫을 수 없다.
 */
export function RevokeDialog({ scope, request, onRevoked, onFailed, locked, onClose }: RevokeDialogProps) {
  const revoking = useParkingRequest(scope);

  const revoke = async (): Promise<void> => {
    if (!request) return;
    const outcome = await runForOutcome(revoking, () => window.deeri.parking.revoke({ id: request.id }));
    if (outcome.data) onRevoked(outcome.data);
    else onFailed(outcome.error);
  };

  return (
    <ConfirmDialog
      open={request !== null}
      title="할인권 적용을 취소할까요?"
      message={request ? revokeSentence(request) : undefined}
      confirmLabel={REVOKE_LABEL}
      busy={revoking.busy}
      confirmDisabled={locked}
      error={revoking.error?.message ?? null}
      onConfirm={() => void revoke()}
      onCancel={() => {
        revoking.clearError();
        onClose();
      }}
    >
      <ul className="verify-details-list welfare-small">
        {REVOKE_EFFECTS.map((line) => (
          <li key={line}>
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}
