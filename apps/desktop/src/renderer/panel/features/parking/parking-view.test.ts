import { PARKING_LIMITS, type ParkingCouponDto, type ParkingRequestDto } from '@deeri/shared';
import { describe, expect, test } from 'vitest';
import type { ParkingCar } from '../../../../common/parking';
import {
  adminRequestTitle,
  applySentence,
  clampCount,
  COUNT_INVALID_MESSAGE,
  countOptions,
  couponLabel,
  countSuffix,
  couponShortage,
  maxCount,
  withCoupon,
  APPLIED_CAR_REQUIRED_MESSAGE,
  APPLYING_STATE_LABEL,
  isApplying,
  requestDetailRows,
  rowSummary,
  stateLabel,
  stateMark,
  canReapply,
  CHECK_COPY,
  isRevoking,
  needsCheck,
  pendingCheck,
  REVOKE_LABEL,
  revokeSentence,
  validateAppliedCar,
  CAR_NUMBER_INVALID_MESSAGE,
  CAR_NUMBER_REQUIRED_MESSAGE,
  carNote,
  applyProblem,
  NO_COUPONS_MESSAGE,
  usageNote,
  countText,
  countTitle,
  COUPON_REQUIRED_MESSAGE,
  couponOptions,
  couponWithRemaining,
  decidedLabel,
  defaultDepartment,
  EMPTY_MEMO_LABEL,
  emptyApplyForm,
  fetchedLabel,
  formFromRequest,
  lengthHint,
  listMinHeight,
  memoPreview,
  memoText,
  mineSummary,
  PARKING_ACCOUNT_MATTERS_NOTE,
  PARKING_MANAGER_CANNOT_UNLINK_NOTICE,
  preselectedCar,
  REJECT_REASON_REQUIRED_MESSAGE,
  REQUEST_STATE_LABELS,
  REQUEST_STATE_MARKS,
  requestTitle,
  shortDateTime,
  validateApplyForm,
  validateReject,
  type ApplyFormValues,
} from './parking-view';

const team = (department: string, name: string) => ({ team: { department, name } }) as Parameters<typeof defaultDepartment>[0];

const coupon = (key: string, name: string, remaining: number | null): ParkingCouponDto => ({ key, name, remaining, usedToday: 0 });

const request = (overrides: Partial<ParkingRequestDto> = {}): ParkingRequestDto => ({
  id: 'r1',
  requester: { id: 'u1', nickname: '성준', name: '박성준' },
  carNumber: '12가 3456',
  couponKey: 'c1',
  couponName: '1시간 할인권',
  count: 1,
  department: 'ABC · 개발팀',
  userName: '박성준',
  company: '신도리코',
  reason: '미팅',
  memo: 'ABC · 개발팀 / 박성준 - 신도리코 / 미팅',
  state: 'pending',
  applying: false,
  revoking: false,
  revokedAt: null,
  revokedBy: null,
  rejectReason: null,
  appliedCarNumber: null,
  // 한국 시간 2026.12.10 14:20
  createdAt: '2026-12-10T05:20:00.000Z',
  decidedAt: null,
  decidedBy: null,
  seen: true,
  ...overrides,
});

const car = (carNumber: string, enteredAt = '13:05'): Pick<ParkingCar, 'carNumber' | 'enteredAt'> => ({ carNumber, enteredAt });

const form = (overrides: Partial<ApplyFormValues> = {}): ApplyFormValues => ({
  carNumber: '12가 3456',
  couponKey: 'c1',
  count: 1,
  department: 'ABC',
  userName: '박성준',
  company: '',
  reason: '',
  ...overrides,
});

describe('account notices', () => {
  test('explains why a parking manager cannot unlink and how the login is removed', () => {
    expect(PARKING_MANAGER_CANNOT_UNLINK_NOTICE).toBe(
      '주차 관리자는 인증을 해제할 수 없습니다. 팀원 화면에서 주차 관리자를 다른 팀원에게 넘기면 이 PC의 로그인이 지워집니다.',
    );
  });

  test('says what the team loses when the login is gone', () => {
    expect(PARKING_ACCOUNT_MATTERS_NOTE).toBe('인증이 풀리면 팀원 모두의 주차 신청·관리가 잠깁니다.');
  });
});

describe('request states', () => {
  test('labels every state', () => {
    expect(REQUEST_STATE_LABELS).toEqual({ pending: '대기', approved: '승인', rejected: '반려', revoked: '취소' });
  });

  test('maps every state to a chip mark', () => {
    expect(REQUEST_STATE_MARKS).toEqual({ pending: 'wait', approved: 'approve', rejected: 'reject', revoked: 'revoke' });
  });
});

describe('applying requests', () => {
  test('only a pending request can be applying', () => {
    expect(isApplying(request({ applying: true }))).toBe(true);
    expect(isApplying(request())).toBe(false);
    expect(isApplying(request({ state: 'approved', applying: true }))).toBe(false);
  });

  test('shows the requester that it is being handled', () => {
    expect(stateLabel(request({ applying: true }), 'mine')).toBe(APPLYING_STATE_LABEL);
    expect(stateLabel(request(), 'mine')).toBe('대기');
    expect(stateLabel(request({ state: 'rejected' }), 'mine')).toBe('반려');
  });

  test('shows the manager that it needs a check', () => {
    expect(stateLabel(request({ applying: true }), 'manager')).toBe(CHECK_COPY.apply.label);
    expect(stateLabel(request(), 'manager')).toBe('대기');
    expect(stateLabel(request({ state: 'approved', applying: true }), 'manager')).toBe('승인');
  });

  test('moves to the apply check when the server says it is applying', () => {
    expect(needsCheck('PARKING_REQUEST_APPLYING', request())).toBe(true);
    expect(needsCheck('PARKING_REQUEST_APPLYING', null)).toBe(true);
  });

  test('moves to the apply check when the refetched request is left applying', () => {
    expect(needsCheck('PARKING_FAILED', request({ applying: true }))).toBe(true);
    expect(needsCheck(null, request({ applying: true }))).toBe(true);
  });

  test('stays put for other failures on a plain pending request', () => {
    expect(needsCheck('PARKING_FAILED', request())).toBe(false);
    expect(needsCheck('NETWORK', null)).toBe(false);
    expect(needsCheck(null, null)).toBe(false);
  });

  test('records the applied car number trimmed', () => {
    expect(validateAppliedCar('r1', ' 12가 3456 ')).toEqual({ ok: true, input: { id: 'r1', carNumber: '12가 3456' } });
  });

  test('requires the applied car number', () => {
    expect(validateAppliedCar('r1', '  ')).toEqual({ ok: false, message: APPLIED_CAR_REQUIRED_MESSAGE });
  });

  test('rejects an applied car number over the limit', () => {
    expect(validateAppliedCar('r1', '1'.repeat(PARKING_LIMITS.carNumberMax + 1)).ok).toBe(false);
  });
});

describe('revoking and revoked requests', () => {
  const by = { id: 'u9', nickname: '달빛', name: '최서연' };
  const approved = request({ state: 'approved', appliedCarNumber: '12가 3456', decidedAt: '2026-12-10T06:00:00.000Z', decidedBy: by });
  const revoked = { ...approved, state: 'revoked' as const, revokedAt: '2026-12-10T07:30:00.000Z', revokedBy: by };

  test('only an approved request can be revoking', () => {
    expect(isRevoking({ ...approved, revoking: true })).toBe(true);
    expect(isRevoking(approved)).toBe(false);
    expect(isRevoking(request({ revoking: true }))).toBe(false);
  });

  test('tells which outcome the manager has to check', () => {
    expect(pendingCheck(request({ applying: true }))).toBe('apply');
    expect(pendingCheck({ ...approved, revoking: true })).toBe('revoke');
    expect(pendingCheck(approved)).toBeNull();
    expect(pendingCheck(revoked)).toBeNull();
  });

  test('shows a revoking request as a check to the manager and still approved to the requester', () => {
    expect(stateLabel({ ...approved, revoking: true }, 'manager')).toBe(CHECK_COPY.revoke.label);
    expect(stateLabel({ ...approved, revoking: true }, 'mine')).toBe('승인');
    expect(stateLabel(revoked, 'mine')).toBe('취소');
    expect(stateLabel(revoked, 'manager')).toBe('취소');
  });

  test('draws both kinds of check as unfinished for the manager only', () => {
    expect(stateMark({ ...approved, revoking: true }, 'manager')).toBe('wait');
    expect(stateMark(request({ applying: true }), 'manager')).toBe('wait');
    expect(stateMark({ ...approved, revoking: true }, 'mine')).toBe('approve');
    expect(stateMark(revoked, 'manager')).toBe('revoke');
  });

  test('moves to the check when a failed revoke left the request revoking', () => {
    expect(needsCheck('PARKING_FAILED', { ...approved, revoking: true })).toBe(true);
    expect(needsCheck('PARKING_FAILED', approved)).toBe(false);
  });

  test('says what the revoke will cancel, on the car the coupon went to', () => {
    expect(revokeSentence({ ...approved, appliedCarNumber: '99나 3456', count: 2 })).toBe('아이파킹에서 99나 3456에 적용한 1시간 할인권 2장을 취소합니다.');
    expect(revokeSentence({ ...approved, appliedCarNumber: null })).toBe('아이파킹에서 12가 3456에 적용한 1시간 할인권 1장을 취소합니다.');
  });

  test('summarises a revoked request with when it was revoked', () => {
    expect(mineSummary(revoked)).toBe('12.10 16:30 · 적용 취소 12가 3456');
    expect(mineSummary({ ...revoked, revokedAt: null })).toBe('12.10 15:00 · 적용 취소 12가 3456');
  });

  test('keeps the approval and adds who revoked and when in the details', () => {
    expect(requestDetailRows(revoked, 'mine').slice(-3)).toEqual([
      { label: '처리', value: '2026.12.10 15:00 · 달빛 (최서연)' },
      { label: '적용한 차량', value: '12가 3456' },
      { label: REVOKE_LABEL, value: '2026.12.10 16:30 · 달빛 (최서연)' },
    ]);
    expect(requestDetailRows({ ...revoked, revokedBy: null }, 'manager').at(-1)).toEqual({ label: REVOKE_LABEL, value: '2026.12.10 16:30' });
  });

  test('lets a rejected or revoked request be sent again', () => {
    expect(canReapply(revoked)).toBe(true);
    expect(canReapply(request({ state: 'rejected' }))).toBe(true);
    expect(canReapply(approved)).toBe(false);
    expect(canReapply(request())).toBe(false);
  });
});

describe('times', () => {
  test('shows a short Korean time without the year', () => {
    expect(shortDateTime('2026-12-10T05:20:00.000Z')).toBe('12.10 14:20');
  });

  test('crosses midnight into the next Korean day', () => {
    expect(shortDateTime('2026-12-09T15:05:00.000Z')).toBe('12.10 00:05');
  });

  test('returns a dash for a missing or broken time', () => {
    expect(shortDateTime(null)).toBe('-');
    expect(shortDateTime('어제')).toBe('-');
  });

  test('labels when the status was read', () => {
    expect(fetchedLabel('2026-12-10T05:32:00.000Z')).toBe('12.10 14:32 확인');
    expect(fetchedLabel(null)).toBe('아직 확인한 적이 없습니다');
  });
});

describe('coupons', () => {
  test('shows a dash for a count that is not a number', () => {
    expect(countText(null)).toBe('-');
    expect(countText(0)).toBe('0');
    expect(countText(32)).toBe('32');
  });

  test('offers coupons with the remaining count and leaves out used-up ones', () => {
    const options = couponOptions([coupon('a', '30분 할인권', 118), coupon('b', '1시간 할인권', 0), coupon('c', '종일 할인권', null)]);
    expect(options).toEqual([
      { value: 'a', label: '30분 할인권 (118장)' },
      { value: 'c', label: '종일 할인권' },
    ]);
  });

  test('returns no options when there are no coupons', () => {
    expect(couponOptions([])).toEqual([]);
  });

  test('adds the remaining count to the requested coupon when it is still listed', () => {
    const coupons = [coupon('c1', '1시간 할인권', 32), coupon('c2', '종일 할인권', null)];
    expect(couponWithRemaining(request(), coupons)).toBe('1시간 할인권 · 32장 남음');
    expect(couponWithRemaining(request({ couponKey: 'c2', couponName: '종일 할인권' }), coupons)).toBe('종일 할인권');
    expect(couponWithRemaining(request({ couponKey: 'gone' }), coupons)).toBe('1시간 할인권');
  });
});

describe('coupon counts', () => {
  const coupons = [coupon('c1', '1시간 할인권', 3), coupon('c2', '종일 할인권', null), coupon('c3', '30분 할인권', 118)];

  test('shows the count only when it is more than one', () => {
    expect(couponLabel(request())).toBe('1시간 할인권');
    expect(couponLabel(request({ count: 2 }))).toBe('1시간 할인권 × 2');
    expect(countSuffix(request({ count: 2 }))).toBe(' × 2');
    expect(countSuffix(request())).toBe('');
    expect(requestTitle(request({ count: 2 }))).toBe('12가 3456 · 1시간 할인권 × 2');
  });

  test('limits the count to what is left, and never past the limit', () => {
    expect(maxCount(coupons, 'c1')).toBe(3);
    expect(maxCount(coupons, 'c2')).toBe(PARKING_LIMITS.countMax);
    expect(maxCount(coupons, 'c3')).toBe(PARKING_LIMITS.countMax);
    expect(maxCount(coupons, '')).toBe(PARKING_LIMITS.countMax);
    expect(maxCount([coupon('z', '다 쓴 할인권', 0)], 'z')).toBe(1);
  });

  test('clamps a count into range', () => {
    expect(clampCount(5, 3)).toBe(3);
    expect(clampCount(0, 3)).toBe(1);
    expect(clampCount(2, 3)).toBe(2);
    expect(clampCount(1.5, 3)).toBe(1);
    expect(clampCount(Number.NaN, 3)).toBe(1);
  });

  test('offers one option per count', () => {
    expect(countOptions(3)).toEqual([
      { value: '1', label: '1장' },
      { value: '2', label: '2장' },
      { value: '3', label: '3장' },
    ]);
    expect(countOptions(0)).toHaveLength(1);
  });

  test('starts the count over when the coupon changes', () => {
    expect(withCoupon(form({ count: 4 }), 'c2')).toEqual(form({ couponKey: 'c2', count: 1 }));
  });

  test('says what will be applied', () => {
    expect(applySentence(request({ count: 2 }))).toBe('1시간 할인권 2장을 적용합니다.');
  });

  test('reports a shortage only when the remaining count is known and too small', () => {
    expect(couponShortage(request({ count: 4 }), coupons)).toBe(
      '1시간 할인권 잔여 3장 · 신청 4장: 남은 수량이 모자라 적용할 수 없습니다. 반려하거나 할인권을 채운 뒤 승인해 주세요.',
    );
    expect(couponShortage(request({ count: 3 }), coupons)).toBeNull();
    expect(couponShortage(request({ couponKey: 'c2', count: 9 }), coupons)).toBeNull();
    expect(couponShortage(request({ couponKey: 'gone', count: 9 }), coupons)).toBeNull();
  });
});

describe('apply form defaults', () => {
  test('starts the department with my department and team', () => {
    expect(defaultDepartment(team('ABC', '개발팀'))).toBe('ABC · 개발팀');
  });

  test('uses only the team name when the department is empty', () => {
    expect(defaultDepartment(team('', '개발팀'))).toBe('개발팀');
  });

  test('cuts a long department to the input limit', () => {
    const value = defaultDepartment(team('가'.repeat(15), '나'.repeat(15)));
    expect(value).toHaveLength(PARKING_LIMITS.departmentMax);
  });

  test('is empty without a user or a team', () => {
    expect(defaultDepartment(null)).toBe('');
    expect(defaultDepartment({ team: null })).toBe('');
  });

  test('builds an empty form around the default department', () => {
    expect(emptyApplyForm(team('ABC', '개발팀'))).toEqual({
      carNumber: '',
      couponKey: '',
      count: 1,
      department: 'ABC · 개발팀',
      userName: '',
      company: '',
      reason: '',
    });
  });

  test('copies a request back into the form', () => {
    expect(formFromRequest(request({ count: 2 }))).toEqual({
      carNumber: '12가 3456',
      couponKey: 'c1',
      count: 2,
      department: 'ABC · 개발팀',
      userName: '박성준',
      company: '신도리코',
      reason: '미팅',
    });
  });
});

describe('validateApplyForm', () => {
  test('passes a filled form and trims it', () => {
    const result = validateApplyForm(form({ carNumber: ' 12가 3456 ', department: ' ABC ' }));
    expect(result).toEqual({
      ok: true,
      input: { carNumber: '12가 3456', couponKey: 'c1', count: 1, department: 'ABC', userName: '박성준', company: '', reason: '' },
    });
  });

  test('accepts only the last four digits', () => {
    expect(validateApplyForm(form({ carNumber: '3456' })).ok).toBe(true);
  });

  test('asks for the car number when it is empty', () => {
    const result = validateApplyForm(form({ carNumber: '   ' }));
    expect(result).toEqual({ ok: false, errors: { carNumber: CAR_NUMBER_REQUIRED_MESSAGE } });
  });

  test('rejects a car number that does not end in four digits', () => {
    const result = validateApplyForm(form({ carNumber: '12가 345' }));
    expect(result).toEqual({ ok: false, errors: { carNumber: CAR_NUMBER_INVALID_MESSAGE } });
  });

  test('asks for a coupon when none is chosen', () => {
    const result = validateApplyForm(form({ couponKey: '' }));
    expect(result).toEqual({ ok: false, errors: { couponKey: COUPON_REQUIRED_MESSAGE } });
  });

  test('reports the car number and the coupon together', () => {
    const result = validateApplyForm(form({ carNumber: '', couponKey: '' }));
    expect(result).toEqual({ ok: false, errors: { carNumber: CAR_NUMBER_REQUIRED_MESSAGE, couponKey: COUPON_REQUIRED_MESSAGE } });
  });

  test('rejects a count outside 1 to the limit', () => {
    expect(validateApplyForm(form({ count: 0 }))).toEqual({ ok: false, errors: { count: COUNT_INVALID_MESSAGE } });
    expect(validateApplyForm(form({ count: PARKING_LIMITS.countMax + 1 })).ok).toBe(false);
    expect(validateApplyForm(form({ count: PARKING_LIMITS.countMax })).ok).toBe(true);
  });

  test('rejects a field over its limit', () => {
    const result = validateApplyForm(form({ reason: '가'.repeat(PARKING_LIMITS.reasonMax + 1) }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toEqual(['reason']);
  });
});

describe('applyProblem', () => {
  test('passes a valid form with its trimmed input', () => {
    const result = applyProblem(form({ carNumber: ' 3456 ' }), true);
    expect(result.ok && result.input.carNumber).toBe('3456');
  });

  test('says there is nothing to apply for when no coupon is left', () => {
    expect(applyProblem(form(), false)).toEqual({ ok: false, message: NO_COUPONS_MESSAGE, errors: {} });
  });

  test('reports every wrong field at once, each under its own name', () => {
    expect(applyProblem(form({ couponKey: '', carNumber: '' }), true)).toEqual({
      ok: false,
      message: null,
      errors: { couponKey: COUPON_REQUIRED_MESSAGE, carNumber: CAR_NUMBER_REQUIRED_MESSAGE },
    });
    expect(applyProblem(form({ carNumber: '12가' }), true)).toEqual({
      ok: false,
      message: null,
      errors: { carNumber: CAR_NUMBER_INVALID_MESSAGE },
    });
  });
});

describe('usageNote', () => {
  const coupons = [coupon('c1', '1시간 할인권', 32), coupon('c2', '종일 할인권', null)];

  test('shows what is left after approval when the remaining count is known', () => {
    expect(usageNote(coupons, 'c1', 2)).toBe('사용 2장 · 승인 후 남는 할인권 30장');
    expect(usageNote(coupons, 'c1', 40)).toBe('사용 40장 · 승인 후 남는 할인권 0장');
  });

  test('shows only the usage when the remaining count is unknown', () => {
    expect(usageNote(coupons, 'c2', 1)).toBe('사용 1장');
    expect(usageNote(coupons, '', 1)).toBe('사용 1장');
  });
});

describe('memo', () => {
  test('counts characters against the limit', () => {
    expect(lengthHint('박성준', 10)).toBe('3 / 10');
    expect(lengthHint('', 20)).toBe('0 / 20');
  });

  test('previews the memo the same way iparking will get it', () => {
    expect(memoPreview({ department: 'ABC', userName: '박성준', company: '신도리코', reason: '미팅' })).toBe('ABC / 박성준 - 신도리코 / 미팅');
    expect(memoPreview({ department: '', userName: '', company: '신도리코', reason: '' })).toBe('신도리코');
  });

  test('says so when every memo field is empty', () => {
    expect(memoPreview({ department: ' ', userName: '', company: '', reason: '' })).toBe(EMPTY_MEMO_LABEL);
    expect(memoText('  ')).toBe(EMPTY_MEMO_LABEL);
    expect(memoText('신도리코')).toBe('신도리코');
  });
});

describe('request rows', () => {
  test('titles a request with the car and the coupon', () => {
    expect(requestTitle(request())).toBe('12가 3456 · 1시간 할인권');
  });

  test('puts the requester first for the manager', () => {
    expect(adminRequestTitle(request())).toBe('성준 (박성준) · 12가 3456 · 1시간 할인권');
    expect(adminRequestTitle(request({ requester: { id: 'u2', nickname: '하늘', name: null } }))).toBe('하늘 · 12가 3456 · 1시간 할인권');
  });

  test('summarises a pending request with when it was made and its memo', () => {
    expect(mineSummary(request())).toBe('12.10 14:20 · ABC · 개발팀 / 박성준 - 신도리코 / 미팅');
    expect(mineSummary(request({ memo: '' }))).toBe(`12.10 14:20 · ${EMPTY_MEMO_LABEL}`);
  });

  test('summarises a rejected request with when it was decided and why', () => {
    const rejected = request({ state: 'rejected', rejectReason: '입차 기록이 없습니다', decidedAt: '2026-12-10T06:00:00.000Z' });
    expect(mineSummary(rejected)).toBe('12.10 15:00 · 반려: 입차 기록이 없습니다');
  });

  test('summarises an approved request with the car the coupon went to', () => {
    const approved = request({ state: 'approved', appliedCarNumber: '12가 3456', decidedAt: '2026-12-10T06:00:00.000Z' });
    expect(mineSummary(approved)).toBe('12.10 15:00 · 적용 12가 3456');
  });

  test('falls back when a decided request is missing its details', () => {
    expect(mineSummary(request({ state: 'rejected' }))).toBe('12.10 14:20 · 반려: -');
    expect(mineSummary(request({ state: 'approved' }))).toBe('12.10 14:20 · 적용 -');
  });

  test('puts the requester before the summary on the manager lists', () => {
    expect(rowSummary(request({ memo: '신도리코' }), 'manager')).toBe('성준 (박성준) · 12.10 14:20 · 신도리코');
    expect(rowSummary(request({ memo: '신도리코' }), 'mine')).toBe('12.10 14:20 · 신도리코');
    const rejected = request({ state: 'rejected', rejectReason: '입차 기록이 없습니다', decidedAt: '2026-12-10T06:00:00.000Z' });
    expect(rowSummary(rejected, 'manager')).toBe('성준 (박성준) · 12.10 15:00 · 반려: 입차 기록이 없습니다');
  });

  test('lists the details of a pending request', () => {
    expect(requestDetailRows(request({ applying: true }), 'mine')).toEqual([
      { label: '상태', value: '처리 중' },
      { label: '메모', value: 'ABC · 개발팀 / 박성준 - 신도리코 / 미팅' },
      { label: '신청', value: '2026.12.10 14:20' },
    ]);
  });

  test('adds the requester for the manager and the outcome once decided', () => {
    const by = { id: 'u9', nickname: '달빛', name: '최서연' };
    const rejected = request({ state: 'rejected', rejectReason: '입차 기록이 없습니다', decidedAt: '2026-12-10T06:00:00.000Z', decidedBy: by });
    expect(requestDetailRows(rejected, 'manager')).toEqual([
      { label: '상태', value: '반려' },
      { label: '신청자', value: '성준 (박성준)' },
      { label: '메모', value: 'ABC · 개발팀 / 박성준 - 신도리코 / 미팅' },
      { label: '신청', value: '2026.12.10 14:20' },
      { label: '처리', value: '2026.12.10 15:00 · 달빛 (최서연)' },
      { label: '반려 사유', value: '입차 기록이 없습니다' },
    ]);
    const approved = request({ state: 'approved', appliedCarNumber: '12가 3456', decidedAt: '2026-12-10T06:00:00.000Z', decidedBy: by });
    expect(requestDetailRows(approved, 'mine').at(-1)).toEqual({ label: '적용한 차량', value: '12가 3456' });
    expect(requestDetailRows(request({ state: 'rejected' }), 'mine').at(-1)).toEqual({ label: '반려 사유', value: '-' });
  });

  test('names who decided, or only the time when they left the team', () => {
    const decided = request({ decidedAt: '2026-12-09T01:31:00.000Z', decidedBy: { id: 'u9', nickname: '달빛', name: '최서연' } });
    expect(decidedLabel(decided)).toBe('2026.12.09 10:31 · 달빛 (최서연)');
    expect(decidedLabel({ ...decided, decidedBy: null })).toBe('2026.12.09 10:31');
    expect(decidedLabel(request())).toBe('-');
  });

  test('titles a list with its total', () => {
    expect(countTitle('내 신청', 7)).toBe('내 신청 7건');
  });
});

describe('listMinHeight', () => {
  test('adds the lines between rows and the frame', () => {
    expect(listMinHeight(5)).toBe(5 * 54 + 4 + 6);
    expect(listMinHeight(1)).toBe(60);
  });

  test('never goes below one row', () => {
    expect(listMinHeight(0)).toBe(60);
    expect(listMinHeight(2.9)).toBe(2 * 54 + 1 + 6);
  });
});

describe('cars', () => {
  test('describes when the car came in', () => {
    expect(carNote(car('12가 3456'))).toBe('입차 13:05');
    expect(carNote(car('12가 3456', ' '))).toBe('입차 시각 없음');
  });

  test('preselects the car when exactly one was found', () => {
    expect(preselectedCar([car('12가 3456')])).toBe('12가 3456');
  });

  test('leaves the choice to the manager otherwise', () => {
    expect(preselectedCar([])).toBeNull();
    expect(preselectedCar([car('12가 3456'), car('34나 3456')])).toBeNull();
  });
});

describe('validateReject', () => {
  test('passes a trimmed reason', () => {
    expect(validateReject('r1', ' 입차 기록이 없습니다 ')).toEqual({ ok: true, input: { id: 'r1', reason: '입차 기록이 없습니다' } });
  });

  test('requires a reason', () => {
    expect(validateReject('r1', '   ')).toEqual({ ok: false, message: REJECT_REASON_REQUIRED_MESSAGE });
  });

  test('rejects a reason over the limit', () => {
    const result = validateReject('r1', '가'.repeat(PARKING_LIMITS.rejectReasonMax + 1));
    expect(result.ok).toBe(false);
  });
});
