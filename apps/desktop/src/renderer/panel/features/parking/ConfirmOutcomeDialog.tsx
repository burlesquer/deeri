import { PARKING_LIMITS, type ParkingRequestDto } from '@deeri/shared';
import { useEffect, useId, useState } from 'react';
import type { Result } from '../../../../common/result';
import { memberLabel } from '../../../../common/team-info';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { TextField } from '../../../shared/ui/TextField';
import { useModalDialog } from '../../../shared/ui/useModalDialog';
import { InfoRows } from '../welfare/parts';
import { CHECK_COPY, couponLabel, memoText, validateAppliedCar, type CheckKind } from './parking-view';
import { useParkingRequest, type ParkingScope } from './useParking';

type Call = Promise<Result<ParkingRequestDto>>;

/** 확인한 대로 마무리하는 요청. 어느 것도 아이파킹에는 아무것도 보내지 않는다. */
const RELEASES: Readonly<Record<CheckKind, (id: string) => Call>> = {
  apply: (id) => window.deeri.parking.releaseApplying({ id }),
  revoke: (id) => window.deeri.parking.releaseRevoking({ id }),
};

export interface ConfirmOutcomeDialogProps {
  scope: ParkingScope;
  /** 무엇을 확인하는지: apply 적용됐는지 / revoke 취소됐는지 */
  kind: CheckKind;
  /** 결과를 확인해야 하는 신청. null이면 닫혀 있다. */
  request: ParkingRequestDto | null;
  /** 방금 실패한 승인 · 적용 취소가 남긴 이유. 맨 위에 보여 준다. */
  cause: string | null;
  /** 기록하거나 되돌렸다. 바뀐 신청을 함께 넘긴다. */
  onDone: (notice: string, request: ParkingRequestDto) => void;
  onClose: () => void;
}

/**
 * 결과 확인 창. 아이파킹에 할인권 적용(또는 취소)을 시작했지만 결과를 알지 못한 신청을, 주차 관리자가 아이파킹에서 직접 확인한 대로 정리한다.
 * 이 창은 아이파킹에 아무것도 보내지 않는다: 일어났으면 그대로 기록만 하고, 안 일어났으면 표시를 지워 앞 상태로 되돌린다.
 */
export function ConfirmOutcomeDialog({ scope, kind, request, cause, onDone, onClose }: ConfirmOutcomeDialogProps) {
  const { dialogRef, bodyRef } = useModalDialog(request !== null);
  const titleId = useId();
  const recording = useParkingRequest(scope);
  const releasing = useParkingRequest(scope);
  const [carNumber, setCarNumber] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  const busy = recording.busy || releasing.busy;
  const copy = CHECK_COPY[kind];
  // 적용을 기록할 때만 실제로 적용된 차량번호를 적는다. 취소는 이미 적어 둔 차량의 것이다.
  const asksCar = kind === 'apply';

  // 창을 열 때마다 신청에 적힌 차량번호로 시작한다.
  const requestId = request?.id ?? null;
  const requestedCar = request?.carNumber ?? '';
  useEffect(() => {
    setCarNumber(requestedCar);
    setInvalid(null);
  }, [requestId, requestedCar]);

  const clearErrors = (): void => {
    recording.clearError();
    releasing.clearError();
  };

  const record = async (): Promise<void> => {
    if (!request) return;
    const id = request.id;
    let call = (): Call => window.deeri.parking.recordRevoked({ id });
    if (asksCar) {
      const checked = validateAppliedCar(id, carNumber);
      if (!checked.ok) return setInvalid(checked.message);
      call = () => window.deeri.parking.recordApplied(checked.input);
    }
    clearErrors();
    const result = await recording.run(call);
    if (result) onDone(copy.recordedNotice, result);
  };

  const release = async (): Promise<void> => {
    if (!request) return;
    clearErrors();
    const result = await releasing.run(() => RELEASES[kind](request.id));
    if (result) onDone(copy.releasedNotice, result);
  };

  const close = (): void => {
    if (busy) return;
    clearErrors();
    onClose();
  };

  const error = recording.error ?? releasing.error;

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="dialog-body pk-confirm" ref={bodyRef}>
        <h2 className="dialog-title" id={titleId}>
          {copy.title}
        </h2>
        {request && (
          <>
            <p className="notice notice-info pk-warning">
              <AlertMark label={copy.label} />
              <span>{cause ? `${cause}\n${copy.explanation}` : copy.explanation}</span>
            </p>
            <InfoRows
              rows={[
                { label: '신청자', value: memberLabel(request.requester) },
                { label: '차량번호', value: request.appliedCarNumber?.trim() || request.carNumber },
                { label: '할인권', value: couponLabel(request) },
                { label: '메모', value: memoText(request.memo) },
              ]}
            />
            {asksCar && (
              <TextField
                label="할인권이 적용된 차량번호"
                value={carNumber}
                onChange={(value) => {
                  setCarNumber(value);
                  setInvalid(null);
                }}
                maxLength={PARKING_LIMITS.carNumberMax}
                error={invalid}
                disabled={busy}
                required
              />
            )}
            {error && (
              <p className="field-error" role="alert">
                {error.message}
              </p>
            )}
            <div className="pk-confirm-actions">
              {/* 버튼 글이 길어 세로로 쌓는다: 주 동작이 맨 위, 닫기가 맨 아래 */}
              <Button size="small" variant="primary" busy={recording.busy} disabled={busy || (asksCar && carNumber.trim() === '')} onClick={() => void record()}>
                {copy.recordLabel}
              </Button>
              <Button size="small" busy={releasing.busy} disabled={busy} onClick={() => void release()}>
                {copy.releaseLabel}
              </Button>
              {!busy && (
                <Button size="small" onClick={close} autoFocus>
                  닫기
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
