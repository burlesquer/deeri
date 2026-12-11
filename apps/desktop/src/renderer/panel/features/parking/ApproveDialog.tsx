import { carNumberTail, type ParkingCouponDto, type ParkingRequestDto } from '@deeri/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ParkingCar } from '../../../../common/parking';
import type { ClientError } from '../../../../common/result';
import { memberLabel } from '../../../../common/team-info';
import { paginate } from '../../../shared/paginate';
import { AlertMark } from '../../../shared/ui/AlertMark';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ListHead } from '../../../shared/ui/ListHead';
import { Pager } from '../../../shared/ui/Pager';
import { InfoRows } from '../welfare/parts';
import { applySentence, carNote, couponShortage, couponWithRemaining, memoText, preselectedCar, shortDateTime } from './parking-view';
import { runForOutcome, useParkingRequest, type ParkingScope } from './useParking';
import '../team/team.css';

const FIRST_PAGE = 1;
/** 한 쪽에 보여 줄 입차 차량 수 */
const CARS_PER_PAGE = 4;
const APPLIES_WARNING = '승인하면 아이파킹에서 할인권이 실제로 적용됩니다.';
const SEARCHING_TEXT = '아이파킹에서 입차 차량을 찾고 있습니다.';
const NO_TAIL_TEXT = '차량번호에서 뒤 4자리를 찾을 수 없어 입차 차량을 찾지 못했습니다.';
const NO_CARS_TEXT = '할인권을 적용할 수 있는 입차 차량을 찾지 못했습니다.';

interface CarPickerProps {
  cars: readonly ParkingCar[];
  value: string | null;
  onChange: (carNumber: string) => void;
  disabled: boolean;
}

/** 찾은 입차 차량(모두 할인권을 적용할 수 있고 뒤 4자리가 같다) 가운데 한 대를 고른다. */
function CarPicker({ cars, value, onChange, disabled }: CarPickerProps) {
  const [page, setPage] = useState(FIRST_PAGE);
  const paged = paginate(cars, page, CARS_PER_PAGE);
  return (
    <div className="team-list">
      <ListHead title={value ? `${value}에 적용합니다.` : '할인권을 적용할 차량을 고르세요.'} live>
        <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="입차 차량" disabled={disabled} />
      </ListHead>
      <fieldset className="successor-list pk-cars" aria-label="입차 차량" disabled={disabled}>
        {paged.items.map((car) => (
          <label className="successor pk-car" key={car.carNumber}>
            <input
              type="radio"
              name="parking-car"
              value={car.carNumber}
              checked={value === car.carNumber}
              onChange={() => onChange(car.carNumber)}
            />
            <span className="pk-car-text">
              <span className="pk-line">{car.carNumber}</span>
              <span className="pk-line successor-meta">{carNote(car)}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}

interface CarSearch {
  /** 차량번호의 뒤 4자리. 꺼낼 수 없으면 null: 찾지 못한다. */
  tail: string | null;
  /** 찾은 차량. 아직 찾지 못했으면(찾는 중, 실패) null */
  cars: readonly ParkingCar[] | null;
  chosen: string | null;
  choose: (carNumber: string) => void;
  busy: boolean;
  error: ClientError | null;
  search: () => void;
  clearError: () => void;
}

/** 창이 열릴 때(신청이 바뀔 때)마다 아이파킹에서 입차 차량을 찾는다. 늦게 도착한 이전 신청의 답은 버린다. */
function useCarSearch(scope: ParkingScope, request: ParkingRequestDto | null): CarSearch {
  const { run, busy, error, clearError } = useParkingRequest(scope);
  const [cars, setCars] = useState<readonly ParkingCar[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const sequence = useRef(0);
  const requestId = request?.id ?? null;
  const tail = request ? carNumberTail(request.carNumber) : null;

  const search = useCallback(async (): Promise<void> => {
    sequence.current += 1;
    const mine = sequence.current;
    setCars(null);
    setChosen(null);
    if (!tail) return;
    const found = await run(() => window.deeri.parking.cars({ tail }));
    if (!found || sequence.current !== mine) return;
    setCars(found);
    setChosen(preselectedCar(found));
  }, [run, tail]);

  useEffect(() => {
    if (requestId) void search();
  }, [requestId, search]);

  return { tail, cars, chosen, choose: setChosen, busy, error, search: () => void search(), clearError };
}

export interface ApproveDialogProps {
  scope: ParkingScope;
  /** 승인할 신청. null이면 닫혀 있다. */
  request: ParkingRequestDto | null;
  /** 지금의 할인권 현황(남은 수량을 보여 준다) */
  coupons: readonly ParkingCouponDto[];
  onApproved: () => void;
  /** 승인이 실패했다: 신청이 '적용 중'으로 남았을 수 있으니 목록을 새로 받게 한다. */
  onFailed: (error: ClientError | null) => void;
  /** 실패한 뒤 신청의 상태를 다시 받는 동안에는 승인할 수 없다. */
  locked: boolean;
  onClose: () => void;
}

/**
 * 승인 확인 창. 열리면 주차 관리자의 이 PC가 아이파킹에서 차량번호 뒤 4자리로 입차 차량을 찾고,
 * 고른 차에 할인권과 메모를 적용한다. 실제로 적용되는 일이므로 차량을 고르기 전에는 승인할 수 없다.
 */
export function ApproveDialog({ scope, request, coupons, onApproved, onFailed, locked, onClose }: ApproveDialogProps) {
  const found = useCarSearch(scope, request);
  const approving = useParkingRequest(scope);
  const { tail, cars, chosen } = found;

  const approve = async (): Promise<void> => {
    if (!request || !chosen) return;
    const outcome = await runForOutcome(approving, () => window.deeri.parking.approve({ id: request.id, carNumber: chosen }));
    if (outcome.data) onApproved();
    else onFailed(outcome.error);
  };

  const close = (): void => {
    found.clearError();
    approving.clearError();
    onClose();
  };

  // 남은 할인권이 신청한 개수보다 적으면 승인할 수 없다.
  const shortage = request ? couponShortage(request, coupons) : null;
  const canRetry = !found.busy && !approving.busy && tail !== null && (cars === null || cars.length === 0);

  return (
    <ConfirmDialog
      open={request !== null}
      title="할인권을 적용할까요?"
      confirmLabel="승인"
      busy={approving.busy}
      confirmDisabled={chosen === null || found.busy || locked || shortage !== null}
      error={(approving.error ?? found.error)?.message ?? null}
      onConfirm={() => void approve()}
      onCancel={close}
    >
      {request && (
        <>
          <InfoRows
            rows={[
              { label: '신청자', value: memberLabel(request.requester) },
              { label: '신청', value: shortDateTime(request.createdAt) },
              { label: '차량번호', value: request.carNumber },
              { label: '할인권', value: couponWithRemaining(request, coupons) },
              { label: '메모', value: memoText(request.memo) },
            ]}
          />
          {found.busy && (
            <p className="pk-cars-empty" role="status">
              {SEARCHING_TEXT}
            </p>
          )}
          {!found.busy && cars && cars.length > 0 && <CarPicker cars={cars} value={chosen} onChange={found.choose} disabled={approving.busy} />}
          {!found.busy && cars?.length === 0 && <p className="pk-cars-empty">{NO_CARS_TEXT}</p>}
          {!tail && <p className="pk-cars-empty">{NO_TAIL_TEXT}</p>}
          {canRetry && (
            <div className="row row-end">
              <Button size="small" onClick={found.search}>
                다시 찾기
              </Button>
            </div>
          )}
          {shortage ? (
            <p className="notice notice-error" role="alert">
              <span>{shortage}</span>
            </p>
          ) : (
            <p className="notice notice-info pk-warning">
              <AlertMark label="실제로 적용됩니다" />
              <span>{`${applySentence(request)}\n${APPLIES_WARNING}`}</span>
            </p>
          )}
        </>
      )}
    </ConfirmDialog>
  );
}
