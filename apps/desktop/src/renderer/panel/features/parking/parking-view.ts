import {
  PARKING_LIMITS,
  parkingMemo,
  parkingRejectSchema,
  parkingRequestCreateSchema,
  type ParkingCouponDto,
  type ParkingRejectRequest,
  type ParkingRequestCreate,
  type ParkingRequestDto,
  type ParkingRequestState,
  type UserDto,
} from '@deeri/shared';
import { parkingApproveInputSchema, type ParkingApproveInput, type ParkingCar } from '../../../../common/parking';
import type { ClientErrorCode } from '../../../../common/result';
import { memberLabel, teamLabel } from '../../../../common/team-info';
import { fieldErrors, firstError } from '../../../../common/validation';
import type { SelectOption } from '../../../shared/ui/select-options';
import { kstDateTime } from '../welfare/dates';

/** 주차 화면의 글과 계산. (순수 계산) 화면 컴포넌트는 여기서 만든 값을 그리기만 한다. */

// ---------- 계정 ----------

export const PARKING_MANAGER_CANNOT_UNLINK_NOTICE =
  '주차 관리자는 인증을 해제할 수 없습니다. 팀원 화면에서 주차 관리자를 다른 팀원에게 넘기면 이 PC의 로그인이 지워집니다.';
export const PARKING_ACCOUNT_MATTERS_NOTE = '인증이 풀리면 팀원 모두의 주차 신청·관리가 잠깁니다.';

// ---------- 상태 ----------

export const REQUEST_STATE_LABELS: Readonly<Record<ParkingRequestState, string>> = {
  pending: '대기',
  approved: '승인',
  rejected: '반려',
  revoked: '취소',
};

/** 상태 칩(.mp-state)의 모양: 대기는 점선, 승인은 검정 바탕, 반려는 취소선, 적용 취소는 테두리만 */
export const REQUEST_STATE_MARKS: Readonly<Record<ParkingRequestState, 'wait' | 'approve' | 'reject' | 'revoke'>> = {
  pending: 'wait',
  approved: 'approve',
  rejected: 'reject',
  revoked: 'revoke',
};

// ---------- 결과를 모르는 신청 (적용 중 · 취소 중) ----------

type Unsure = Pick<ParkingRequestDto, 'state' | 'applying' | 'revoking'>;

/**
 * 주차 관리자의 앱이 아이파킹에 적용을 시작했는데 끝났는지 서버가 모르는 신청.
 * 다시 적용하면 할인권이 두 번 나갈 수 있으므로 승인 · 반려 · 취소를 막고, 주차 관리자가 아이파킹에서 확인하게 한다.
 */
export const isApplying = (request: Pick<Unsure, 'state' | 'applying'>): boolean => request.state === 'pending' && request.applying;

/** 적용 취소를 시작했는데 끝났는지 모르는 신청(승인 상태로 남아 있다). 적용 중과 똑같이 사람이 확인해 마무리한다. */
export const isRevoking = (request: Pick<Unsure, 'state' | 'revoking'>): boolean => request.state === 'approved' && request.revoking;

/** 주차 관리자가 아이파킹에서 확인해야 하는 일: apply 적용됐는지 / revoke 취소됐는지 */
export type CheckKind = 'apply' | 'revoke';

export function pendingCheck(request: Unsure): CheckKind | null {
  if (isApplying(request)) return 'apply';
  return isRevoking(request) ? 'revoke' : null;
}

/** 낸 사람에게는 「처리 중」으로 보인다. */
export const APPLYING_STATE_LABEL = '처리 중';
export const APPLYING_CANCEL_NOTE = '주차 관리자가 처리하고 있어 취소할 수 없습니다.';

export interface CheckCopy {
  /** 주차 관리자의 상태 칩과 느낌표가 읽는 말 */
  label: string;
  title: string;
  explanation: string;
  /** 아이파킹에서 일어난 것을 확인했다: 그대로 기록한다 */
  recordLabel: string;
  recordedNotice: string;
  /** 일어나지 않았다: 표시를 지워 앞 상태로 되돌린다 */
  releaseLabel: string;
  releasedNotice: string;
}

/** 확인 창과 줄에 쓰는 글. 두 경우가 같은 창을 쓰고 글과 부르는 요청만 다르다. */
export const CHECK_COPY: Readonly<Record<CheckKind, CheckCopy>> = {
  apply: {
    label: '적용 확인 필요',
    title: '할인권이 적용됐는지 확인해 주세요',
    explanation: '할인권 적용을 시작했지만 결과를 확인하지 못했습니다. 아이파킹 멤버스에서 이 차량에 할인권이 적용됐는지 확인해 주세요.',
    recordLabel: '적용됨 · 승인으로 기록',
    recordedNotice: '승인으로 기록했습니다.',
    releaseLabel: '적용 안 됨 · 대기로 되돌리기',
    releasedNotice: '대기로 되돌렸습니다. 다시 승인하거나 반려할 수 있습니다.',
  },
  revoke: {
    label: '취소 확인 필요',
    title: '할인권이 취소됐는지 확인해 주세요',
    explanation: '할인권 취소를 시작했지만 결과를 확인하지 못했습니다. 아이파킹 멤버스에서 이 차량의 할인 내역을 확인해 주세요.',
    recordLabel: '취소됨으로 기록',
    recordedNotice: '취소됨으로 기록했습니다.',
    releaseLabel: '취소 안 됨 · 승인으로 되돌리기',
    releasedNotice: '승인으로 되돌렸습니다.',
  },
};

/** 목록을 보는 사람: 신청을 낸 사람(mine)인지 주차 관리자(manager)인지. 세 목록이 같은 줄과 같은 상세를 쓰고 이것만 다르다. */
export type Viewer = 'mine' | 'manager';

/**
 * 상태 칩과 상세에 쓰는 상태 이름. 결과를 모르는 신청만 보는 사람에 따라 다르게 부른다:
 * 주차 관리자에게는 확인할 일로, 낸 사람에게는 적용 중이면 「처리 중」, 취소 중이면 아직 「승인」으로 보인다.
 */
export function stateLabel(request: Unsure, viewer: Viewer): string {
  const check = pendingCheck(request);
  if (check && viewer === 'manager') return CHECK_COPY[check].label;
  return check === 'apply' ? APPLYING_STATE_LABEL : REQUEST_STATE_LABELS[request.state];
}

/** 상태 칩의 모양. 주차 관리자가 확인해야 하는 신청은 어느 쪽이든 아직 끝나지 않은 일(점선)로 보인다. */
export const stateMark = (request: Unsure, viewer: Viewer): (typeof REQUEST_STATE_MARKS)[ParkingRequestState] =>
  viewer === 'manager' && pendingCheck(request) ? 'wait' : REQUEST_STATE_MARKS[request.state];

/**
 * 승인 · 반려 · 적용 취소가 실패한 뒤 확인 창으로 넘어가야 하는지:
 * 서버가 처리 중이라고 거절했거나(PARKING_REQUEST_APPLYING), 다시 받아 보니 결과를 모르는 채 남아 있을 때.
 */
export const needsCheck = (code: ClientErrorCode | null, request: Unsure | null): boolean =>
  code === 'PARKING_REQUEST_APPLYING' || (request !== null && pendingCheck(request) !== null);

// ---------- 적용 취소 ----------

export const REVOKE_LABEL = '적용 취소';
export const REVOKED_NOTICE = '적용을 취소했습니다. 할인권 수량이 되돌아왔습니다.';
/** 낸 사람의 상세에 보이는 한 줄 */
export const REVOKED_NOTE = '주차 관리자가 적용을 취소했습니다.';
export const REVOKE_EFFECTS = [
  '할인권 수량이 되돌아옵니다.',
  '신청자에게 취소됨으로 표시됩니다.',
  '출차했거나 아이파킹이 막으면 취소되지 않습니다.',
] as const;

/** 적용 취소 확인 창의 한 문장: 어느 차에 적용한 무엇을 취소하는지 */
export const revokeSentence = (request: Pick<ParkingRequestDto, 'carNumber' | 'appliedCarNumber' | 'couponName' | 'count'>): string =>
  `아이파킹에서 ${request.appliedCarNumber?.trim() || request.carNumber}에 적용한 ${request.couponName} ${request.count}장을 취소합니다.`;

/** 반려됐거나 적용이 취소된 신청은 같은 내용으로 다시 낼 수 있다. */
export const canReapply = (request: Pick<ParkingRequestDto, 'state'>): boolean => request.state === 'rejected' || request.state === 'revoked';

export const APPLIED_CAR_REQUIRED_MESSAGE = '할인권이 적용된 차량번호를 적어 주세요.';

export type AppliedCarResult = { ok: true; input: ParkingApproveInput } | { ok: false; message: string };

/** 「승인으로 기록」에 적는 차량번호를 확인한다. (아이파킹에는 아무것도 보내지 않는다) */
export function validateAppliedCar(id: string, carNumber: string): AppliedCarResult {
  const value = { id, carNumber };
  const parsed = parkingApproveInputSchema.safeParse(value);
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, message: firstError(parkingApproveInputSchema, value, APPLIED_CAR_REQUIRED_MESSAGE) ?? APPLIED_CAR_REQUIRED_MESSAGE };
}

// ---------- 시각 ----------

/** ISO 시각을 목록의 좁은 칸에 맞는 한국 시간 '12.10 14:20'으로. 해석할 수 없으면 '-' */
export function shortDateTime(iso: string | null): string {
  const full = kstDateTime(iso);
  return full === '-' ? full : full.slice(5);
}

/** 현황을 아이파킹에서 읽은 시각. 올린 적이 없으면 그렇게 말한다. */
export const fetchedLabel = (fetchedAt: string | null): string =>
  fetchedAt ? `${shortDateTime(fetchedAt)} 확인` : '아직 확인한 적이 없습니다';

// ---------- 할인권 ----------

/** 수량이 숫자가 아니면(무제한 등) '-' */
export const countText = (count: number | null): string => (count === null ? '-' : String(count));

/** 고를 수 있는 할인권: 다 쓴 것(잔여 0)은 뺀다. 이름 뒤에 잔여 수량을 붙인다. */
export const couponOptions = (coupons: readonly ParkingCouponDto[]): readonly SelectOption[] =>
  coupons
    .filter((coupon) => coupon.remaining !== 0)
    .map((coupon) => ({
      value: coupon.key,
      label: coupon.remaining === null ? coupon.name : `${coupon.name} (${coupon.remaining}장)`,
    }));

/** 할인권 이름과 개수: 한 장이면 이름만, 여러 장이면 '1시간 할인권 × 2' */
export const couponLabel = (request: Pick<ParkingRequestDto, 'couponName' | 'count'>): string =>
  `${request.couponName}${countSuffix(request)}`;

/** 여러 장일 때 이름 뒤에 붙는 개수(' × 2'). 좁은 줄에서 이름이 줄어도 개수는 따로 놓아 늘 보이게 한다. 한 장이면 빈 글자 */
export const countSuffix = (request: Pick<ParkingRequestDto, 'count'>): string => (request.count > 1 ? ` × ${request.count}` : '');

export const FIRST_COUNT = 1;

/** 한 번에 신청할 수 있는 개수의 끝: 남은 수량이 숫자면 그만큼까지, 그래도 countMax는 넘지 않는다. 할인권을 아직 고르지 않았으면 countMax */
export function maxCount(coupons: readonly ParkingCouponDto[], couponKey: string): number {
  const remaining = coupons.find((coupon) => coupon.key === couponKey)?.remaining ?? null;
  return remaining === null ? PARKING_LIMITS.countMax : Math.max(FIRST_COUNT, Math.min(PARKING_LIMITS.countMax, remaining));
}

/** 개수를 고를 수 있는 범위(1 ~ max) 안으로 끌어온다. */
export const clampCount = (count: number, max: number): number =>
  Number.isInteger(count) ? Math.min(Math.max(count, FIRST_COUNT), Math.max(FIRST_COUNT, max)) : FIRST_COUNT;

/** 개수 드롭다운의 선택지: 1 ~ max */
export const countOptions = (max: number): readonly SelectOption[] =>
  Array.from({ length: Math.max(FIRST_COUNT, max) }, (_, index) => ({ value: String(index + 1), label: `${index + 1}장` }));

/** 승인 창의 한 문장: 무엇을 몇 장 적용하는지 */
export const applySentence = (request: Pick<ParkingRequestDto, 'couponName' | 'count'>): string =>
  `${request.couponName} ${request.count}장을 적용합니다.`;

/** 남은 수량이 신청한 개수보다 적으면 그 이유(승인할 수 없다). 넉넉하거나 수량을 모르면 null */
export function couponShortage(
  request: Pick<ParkingRequestDto, 'couponKey' | 'couponName' | 'count'>,
  coupons: readonly ParkingCouponDto[],
): string | null {
  const remaining = coupons.find((coupon) => coupon.key === request.couponKey)?.remaining ?? null;
  if (remaining === null || remaining >= request.count) return null;
  return `${request.couponName} 잔여 ${remaining}장 · 신청 ${request.count}장: 남은 수량이 모자라 적용할 수 없습니다. 반려하거나 할인권을 채운 뒤 승인해 주세요.`;
}

/** 승인 창에 보여 주는 할인권: 지금 현황에 있으면 남은 수량을 붙인다. */
export function couponWithRemaining(request: Pick<ParkingRequestDto, 'couponKey' | 'couponName'>, coupons: readonly ParkingCouponDto[]): string {
  const remaining = coupons.find((coupon) => coupon.key === request.couponKey)?.remaining ?? null;
  return remaining === null ? request.couponName : `${request.couponName} · ${remaining}장 남음`;
}

// ---------- 신청 폼 ----------

export interface ApplyFormValues {
  carNumber: string;
  couponKey: string;
  /** 할인권 개수(1 ~ countMax) */
  count: number;
  department: string;
  userName: string;
  company: string;
  reason: string;
}

/** 사용 부서의 처음 값: 내 `부서명 · 팀명`. 입력칸 길이에 맞춰 자른다. */
export const defaultDepartment = (user: Pick<UserDto, 'team'> | null): string =>
  user?.team ? teamLabel(user.team).slice(0, PARKING_LIMITS.departmentMax) : '';

export const emptyApplyForm = (user: Pick<UserDto, 'team'> | null): ApplyFormValues => ({
  carNumber: '',
  couponKey: '',
  count: FIRST_COUNT,
  department: defaultDepartment(user),
  userName: '',
  company: '',
  reason: '',
});

/** 할인권을 바꾸면 개수는 1부터 다시 고른다(남은 수량이 다르다). */
export const withCoupon = (values: ApplyFormValues, couponKey: string): ApplyFormValues => ({ ...values, couponKey, count: FIRST_COUNT });

/** 다시 신청: 그 신청에 적었던 값을 폼으로 되돌린다. */
export const formFromRequest = (request: ParkingRequestDto): ApplyFormValues => ({
  carNumber: request.carNumber,
  couponKey: request.couponKey,
  count: request.count,
  department: request.department,
  userName: request.userName,
  company: request.company,
  reason: request.reason,
});

export const CAR_NUMBER_REQUIRED_MESSAGE = '차량번호를 적어 주세요.';
export const CAR_NUMBER_INVALID_MESSAGE = '차량번호는 숫자 4자리로 끝나야 합니다.';
export const COUPON_REQUIRED_MESSAGE = '할인권을 골라 주세요.';
export const COUNT_INVALID_MESSAGE = `개수는 1 ~ ${PARKING_LIMITS.countMax}장으로 골라 주세요.`;

export type ApplyFormErrors = Partial<Record<keyof ApplyFormValues, string>>;
export type ApplyFormResult = { ok: true; input: ParkingRequestCreate } | { ok: false; errors: ApplyFormErrors };

const APPLY_FALLBACKS: Readonly<Record<string, string>> = {
  carNumber: CAR_NUMBER_INVALID_MESSAGE,
  couponKey: COUPON_REQUIRED_MESSAGE,
  count: COUNT_INVALID_MESSAGE,
};

/** 서버에 보내기 전에 계약(parkingRequestCreateSchema)으로 확인한다. 통과하면 다듬어진 값을 돌려준다. */
export function validateApplyForm(values: ApplyFormValues): ApplyFormResult {
  if (values.carNumber.trim() === '') {
    const rest = fieldErrors(parkingRequestCreateSchema, values, APPLY_FALLBACKS);
    return { ok: false, errors: { ...rest, carNumber: CAR_NUMBER_REQUIRED_MESSAGE } };
  }
  const parsed = parkingRequestCreateSchema.safeParse(values);
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, errors: fieldErrors(parkingRequestCreateSchema, values, APPLY_FALLBACKS) };
}

export const NO_COUPONS_MESSAGE = '지금 신청할 수 있는 할인권이 없습니다.';

/** 보낼 수 없을 때: 칸마다 그 아래에 보여 줄 말(errors)과, 어느 칸의 것도 아닌 한 줄(message) */
export type ApplyProblem =
  | { ok: true; input: ParkingRequestCreate }
  | { ok: false; message: string | null; errors: ApplyFormErrors };

/** 「신청」을 눌렀을 때: 보낼 수 있으면 다듬어진 값을, 아니면 틀린 칸을 모두 돌려준다. */
export function applyProblem(values: ApplyFormValues, hasCoupons: boolean): ApplyProblem {
  if (!hasCoupons) return { ok: false, message: NO_COUPONS_MESSAGE, errors: {} };
  const checked = validateApplyForm(values);
  if (checked.ok) return checked;
  return { ok: false, message: null, errors: checked.errors };
}

/** 폼 아랫줄의 요약: 몇 장을 쓰고, 승인되면 몇 장이 남는지(남은 수량이 숫자일 때만) */
export function usageNote(coupons: readonly ParkingCouponDto[], couponKey: string, count: number): string {
  const remaining = coupons.find((coupon) => coupon.key === couponKey)?.remaining ?? null;
  return remaining === null ? `사용 ${count}장` : `사용 ${count}장 · 승인 후 남는 할인권 ${Math.max(0, remaining - count)}장`;
}

/** 입력칸 아래의 글자 수: '3 / 10' */
export const lengthHint = (value: string, max: number): string => `${value.length} / ${max}`;

export const EMPTY_MEMO_LABEL = '(메모 없음)';

/** 아이파킹 메모로 들어갈 글. 네 칸이 모두 비면 비었다고 말한다. */
export const memoPreview = (values: Pick<ApplyFormValues, 'department' | 'userName' | 'company' | 'reason'>): string =>
  parkingMemo(values) || EMPTY_MEMO_LABEL;

/** 이미 만들어진 메모(신청에 적힌 것)를 보여 줄 때 */
export const memoText = (memo: string): string => memo.trim() || EMPTY_MEMO_LABEL;

// ---------- 신청 한 줄 ----------

/** 첫 줄: '12가 3456 · 1시간 할인권', 여러 장이면 '12가 3456 · 1시간 할인권 × 2' */
export const requestTitle = (request: Pick<ParkingRequestDto, 'carNumber' | 'couponName' | 'count'>): string =>
  `${request.carNumber} · ${couponLabel(request)}`;

/** 관리자가 보는 첫 줄: '성준 (박성준) · 12가 3456 · 1시간 할인권' */
export const adminRequestTitle = (request: Pick<ParkingRequestDto, 'requester' | 'carNumber' | 'couponName' | 'count'>): string =>
  `${memberLabel(request.requester)} · ${requestTitle(request)}`;

type Outcome = Pick<ParkingRequestDto, 'state' | 'memo' | 'rejectReason' | 'appliedCarNumber'>;

/** 결과만 한 마디로: 반려는 사유, 승인과 적용 취소는 그 차량, 대기는 메모 */
function outcomeText(request: Outcome): string {
  if (request.state === 'rejected') return `반려: ${request.rejectReason?.trim() || '-'}`;
  if (request.state === 'approved') return `적용 ${request.appliedCarNumber?.trim() || '-'}`;
  if (request.state === 'revoked') return `적용 취소 ${request.appliedCarNumber?.trim() || '-'}`;
  return memoText(request.memo);
}

/** 내 신청의 둘째 줄: 대기는 신청 시각과 메모, 처리된 것은 처리 시각과 결과 */
export function mineSummary(request: Outcome & Pick<ParkingRequestDto, 'createdAt' | 'decidedAt' | 'revokedAt'>): string {
  const decided = request.state === 'revoked' ? (request.revokedAt ?? request.decidedAt) : request.decidedAt;
  const when = request.state === 'pending' ? request.createdAt : (decided ?? request.createdAt);
  return `${shortDateTime(when)} · ${outcomeText(request)}`;
}

/** 목록의 둘째 줄. 주차 관리자에게는 누가 냈는지를 앞에 붙인다(첫 줄의 차량 · 할인권이 잘리지 않게 신청자는 여기에 둔다). */
export const rowSummary = (
  request: Outcome & Pick<ParkingRequestDto, 'requester' | 'createdAt' | 'decidedAt' | 'revokedAt'>,
  viewer: Viewer,
): string => (viewer === 'manager' ? `${memberLabel(request.requester)} · ${mineSummary(request)}` : mineSummary(request));

export interface DetailRow {
  label: string;
  value: string;
}

/** 신청 한 건의 상세. 줄이지 않고 다 보여 준다: 반려는 사유, 승인은 적용한 차량과 처리한 사람, 적용 취소는 거기에 취소한 사람과 시각 */
export function requestDetailRows(request: ParkingRequestDto, viewer: Viewer): readonly DetailRow[] {
  const requester: readonly DetailRow[] = viewer === 'manager' ? [{ label: '신청자', value: memberLabel(request.requester) }] : [];
  const decided: readonly DetailRow[] = request.state === 'pending' ? [] : [{ label: '처리', value: decidedLabel(request) }];
  const applied: readonly DetailRow[] = [{ label: '적용한 차량', value: request.appliedCarNumber?.trim() || '-' }];
  const outcomes: Readonly<Record<ParkingRequestDto['state'], readonly DetailRow[]>> = {
    pending: [],
    approved: applied,
    rejected: [{ label: '반려 사유', value: request.rejectReason?.trim() || '-' }],
    revoked: [...applied, { label: REVOKE_LABEL, value: whoWhen(request.revokedAt, request.revokedBy) }],
  };
  const outcome = outcomes[request.state];
  return [
    { label: '상태', value: stateLabel(request, viewer) },
    ...requester,
    { label: '메모', value: memoText(request.memo) },
    { label: '신청', value: kstDateTime(request.createdAt) },
    ...decided,
    ...outcome,
  ];
}

/** 처리한 사람까지 적은 처리 시각: '2026.12.09 10:31 · 달빛 (최서연)'. 그 사람이 팀을 나갔으면 시각만 */
export const decidedLabel = (request: Pick<ParkingRequestDto, 'decidedAt' | 'decidedBy'>): string =>
  whoWhen(request.decidedAt, request.decidedBy);

function whoWhen(at: string | null, by: ParkingRequestDto['decidedBy']): string {
  const when = kstDateTime(at);
  return by ? `${when} · ${memberLabel(by)}` : when;
}

/** 목록 제목: '내 신청 7건' */
export const countTitle = (name: string, total: number): string => `${name} ${total}건`;

// ---------- 목록의 높이 ----------

/** 신청 한 줄(.mp-doc)의 높이 */
const DOC_HEIGHT_PX = 54;
/** 위아래 테두리(3px씩) */
const LIST_FRAME_PX = 6;

/** 한 쪽 분량의 높이: 마지막 쪽에 줄이 적어도 화면이 오르내리지 않게 한다. (줄 + 줄 사이 선 1px + 테두리) */
export const listMinHeight = (rows: number): number => {
  const count = Math.max(1, Math.floor(rows));
  return count * DOC_HEIGHT_PX + (count - 1) + LIST_FRAME_PX;
};

// ---------- 승인 · 반려 ----------

/** 승인 창이 보는 입차 차량. 메인 프로세스가 할인권을 적용할 수 있고 뒤 4자리가 같은 차만 돌려준다. */
type FoundCar = Pick<ParkingCar, 'carNumber' | 'enteredAt'>;

/** 입차 차량 한 줄에 붙는 입차 시각 */
export const carNote = (car: FoundCar): string => (car.enteredAt.trim() ? `입차 ${car.enteredAt.trim()}` : '입차 시각 없음');

/** 처음부터 골라 둘 차량: 찾은 차가 꼭 한 대일 때만. 여러 대면 주차 관리자가 골라야 한다. */
export const preselectedCar = (cars: readonly FoundCar[]): string | null => (cars.length === 1 ? (cars[0]?.carNumber ?? null) : null);

export const REJECT_REASON_REQUIRED_MESSAGE = '반려 사유를 적어 주세요.';

export type RejectResult = { ok: true; input: ParkingRejectRequest } | { ok: false; message: string };

/** 반려 사유를 계약(parkingRejectSchema)으로 확인한다. */
export function validateReject(id: string, reason: string): RejectResult {
  const value = { id, reason };
  const parsed = parkingRejectSchema.safeParse(value);
  if (parsed.success) return { ok: true, input: parsed.data };
  return { ok: false, message: firstError(parkingRejectSchema, value, REJECT_REASON_REQUIRED_MESSAGE) ?? REJECT_REASON_REQUIRED_MESSAGE };
}
