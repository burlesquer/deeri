import { PARKING_LIMITS, type ParkingCouponDto, type ParkingRequestCreate } from '@deeri/shared';
import { useState } from 'react';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { FormTitle } from '../../../shared/ui/FormTitle';
import { isDirty } from '../../../shared/ui/discard-guard';
import { useDiscardGuard } from '../../../shared/ui/useDiscardGuard';
import { Notice } from '../../../shared/ui/Notice';
import { SelectField } from '../../../shared/ui/SelectField';
import { TextField } from '../../../shared/ui/TextField';
import {
  applyProblem,
  clampCount,
  countOptions,
  couponOptions,
  lengthHint,
  maxCount,
  memoPreview,
  requestTitle,
  usageNote,
  withCoupon,
  type ApplyFormErrors,
  type ApplyFormValues,
} from './parking-view';
import { useParkingRequest, type ParkingScope } from './useParking';

const CAR_NUMBER_HINT = '뒤 4자리만 적어도 됩니다';
const SUBMIT_NOTE = '주차 관리자가 승인하면 할인권이 적용됩니다.';

/** 메모가 되는 네 칸. 모두 비워도 된다. 글자 수를 제한해 화면이 길어지지 않게 한다. */
const MEMO_FIELDS = [
  { name: 'department', label: '사용 부서', max: PARKING_LIMITS.departmentMax },
  { name: 'userName', label: '사용자명', max: PARKING_LIMITS.userNameMax },
  { name: 'company', label: '업체명', max: PARKING_LIMITS.companyMax },
  { name: 'reason', label: '사용 사유', max: PARKING_LIMITS.reasonMax },
] as const;

export interface ApplyFormProps {
  scope: ParkingScope;
  /** 처음 채워 둘 값: 빈 폼이거나, 「다시 신청」으로 가져온 반려된 신청의 내용 */
  initial: ApplyFormValues;
  /** 지금의 할인권 현황(고를 수 있는 할인권과 남은 수량) */
  coupons: readonly ParkingCouponDto[];
  onClose: () => void;
  /** 신청이 끝났다. */
  onDone: () => void;
}

/**
 * 새 신청. 메일플러그 연차의 새 신청(LeaveForm)과 같은 짜임이다: 「취소」로 그만두면 적던 내용은 버리고(쓰던 것이 있으면 한 번 묻는다),
 * 「신청」을 누르면 확인 창에서 한 번 더 보고 보낸다. 아이파킹으로 바로 가지 않고 주차 관리자에게 간다.
 */
export function ApplyForm({ scope, initial, coupons, onClose, onDone }: ApplyFormProps) {
  const [values, setValues] = useState<ApplyFormValues>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<ApplyFormErrors>({});
  const [confirming, setConfirming] = useState<ParkingRequestCreate | null>(null);
  const applying = useParkingRequest(scope);
  const guard = useDiscardGuard({ dirty: isDirty(initial, values), busy: applying.busy, onClose });

  const options = couponOptions(coupons);
  // 다 쓰였거나 없어진 할인권은 고르지 않은 것으로 본다.
  const couponKey = options.some((option) => option.value === values.couponKey) ? values.couponKey : '';
  // 고를 수 있는 개수는 그 할인권이 남은 만큼까지다.
  const countLimit = maxCount(coupons, couponKey);
  const count = clampCount(values.count, countLimit);
  const shown = { ...values, couponKey, count };

  const set = (name: Exclude<keyof ApplyFormValues, 'count'>, value: string): void => setValues({ ...values, [name]: value });

  const review = (): void => {
    const checked = applyProblem(shown, options.length > 0);
    setProblem(checked.ok ? null : checked.message);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) setConfirming(checked.input);
  };

  const submit = async (): Promise<void> => {
    if (!confirming) return;
    const created = await applying.run(() => window.deeri.parking.createRequest(confirming));
    if (created) onDone();
  };

  const couponName = coupons.find((coupon) => coupon.key === confirming?.couponKey)?.name ?? '';

  return (
    <div className="stack stack-tight">
      <FormTitle title="새 신청" level={2} />
      <SelectField
        label="할인권"
        value={couponKey}
        options={options}
        onChange={(value) => setValues(withCoupon(values, value))}
        error={errors.couponKey}
      />
      <div className="field-pair">
        <TextField
          label="차량번호"
          value={values.carNumber}
          onChange={(value) => set('carNumber', value)}
          maxLength={PARKING_LIMITS.carNumberMax}
          hint={CAR_NUMBER_HINT}
          error={errors.carNumber}
          autoComplete="off"
        />
        <SelectField
          label="개수"
          value={String(count)}
          options={countOptions(countLimit)}
          onChange={(value) => setValues({ ...values, count: Number(value) })}
          error={errors.count}
        />
      </div>
      {[MEMO_FIELDS.slice(0, 2), MEMO_FIELDS.slice(2)].map((pair) => (
        <div className="field-pair" key={pair.map((field) => field.name).join('-')}>
          {pair.map((field) => (
            <TextField
              key={field.name}
              label={field.label}
              value={values[field.name]}
              onChange={(value) => set(field.name, value)}
              maxLength={field.max}
              hint={lengthHint(values[field.name], field.max)}
              error={errors[field.name]}
              autoComplete="off"
            />
          ))}
        </div>
      ))}
      <p className="notice pk-memo">
        <span className="notice-tag">아이파킹 메모</span>
        <span title={memoPreview(values)}>{memoPreview(values)}</span>
      </p>
      {problem && <Notice tone="error">{problem}</Notice>}
      <div className="verify-actions mp-submit">
        <p className="mp-small">{usageNote(coupons, couponKey, count)}</p>
        <Button onClick={guard.requestClose} disabled={applying.busy}>
          취소
        </Button>
        <Button variant="primary" onClick={review}>
          신청
        </Button>
      </div>
      <ConfirmDialog
        open={confirming !== null}
        title="이대로 신청할까요?"
        confirmLabel="신청"
        busy={applying.busy}
        error={applying.error?.message ?? null}
        onConfirm={() => void submit()}
        onCancel={() => {
          setConfirming(null);
          applying.clearError();
        }}
      >
        {confirming && (
          <ul className="verify-details-list welfare-small">
            <li>
              <span>{requestTitle({ carNumber: confirming.carNumber, couponName, count: confirming.count })}</span>
            </li>
            <li>
              <span>메모 {memoPreview(confirming)}</span>
            </li>
            <li>
              <span>{SUBMIT_NOTE}</span>
            </li>
          </ul>
        )}
      </ConfirmDialog>
      {guard.dialog}
    </div>
  );
}
