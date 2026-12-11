import { carNumberTail, PARKING_LIMITS, parkingMemo, parkingRejectSchema, parkingRequestCreateSchema } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { parkingApproveInputSchema, parkingCarsQuerySchema } from './parking';

const memo = (department: string, userName: string, company: string, reason: string): string =>
  parkingMemo({ department, userName, company, reason });

describe('parkingMemo', () => {
  it('joins 부서 / 사용자 - 업체 / 사유', () => {
    expect(memo('ABC', '박성준', '신도리코', '프린터 A/S')).toBe('ABC / 박성준 - 신도리코 / 프린터 A/S');
  });

  it('drops a separator together with its blank', () => {
    expect(memo('ABC', '박성준', '', '')).toBe('ABC / 박성준');
    expect(memo('', '', '신도리코', '')).toBe('신도리코');
    expect(memo('ABC', '', '신도리코', '')).toBe('ABC / 신도리코');
    expect(memo('', '박성준', '', '미팅')).toBe('박성준 / 미팅');
    expect(memo('ABC', '', '', '미팅')).toBe('ABC / 미팅');
  });

  it('is empty when nothing was written, and ignores surrounding spaces', () => {
    expect(memo('', '', '', '')).toBe('');
    expect(memo('  ', ' 박성준 ', '   ', '')).toBe('박성준');
  });
});

describe('carNumberTail', () => {
  it('takes the last four digits, ignoring spaces', () => {
    expect(carNumberTail('12가 3456')).toBe('3456');
    expect(carNumberTail('3456')).toBe('3456');
    expect(carNumberTail('서울12가3456 ')).toBe('3456');
  });

  it('is null unless the number ends in four digits', () => {
    expect(carNumberTail('12가 345')).toBeNull();
    expect(carNumberTail('3456가')).toBeNull();
    expect(carNumberTail('')).toBeNull();
  });
});

describe('request schemas', () => {
  const valid = { carNumber: ' 12가3456 ', couponKey: 'K1', count: 1, department: 'ABC', userName: '', company: '', reason: '' };

  it('trims and accepts blanks in the optional lines', () => {
    expect(parkingRequestCreateSchema.parse(valid)).toMatchObject({ carNumber: '12가3456', userName: '' });
  });

  it('rejects a car number without a four-digit tail and lines over the limit', () => {
    expect(parkingRequestCreateSchema.safeParse({ ...valid, carNumber: '12가' }).success).toBe(false);
    expect(parkingRequestCreateSchema.safeParse({ ...valid, couponKey: '' }).success).toBe(false);
    const long = 'ㄱ'.repeat(PARKING_LIMITS.reasonMax + 1);
    expect(parkingRequestCreateSchema.safeParse({ ...valid, reason: long }).success).toBe(false);
  });

  it('takes one to countMax coupons', () => {
    for (const count of [0, PARKING_LIMITS.countMax + 1, 1.5]) {
      expect(parkingRequestCreateSchema.safeParse({ ...valid, count }).success).toBe(false);
    }
    expect(parkingRequestCreateSchema.safeParse({ ...valid, count: PARKING_LIMITS.countMax }).success).toBe(true);
  });

  it('needs a reason to reject', () => {
    expect(parkingRejectSchema.safeParse({ id: 'r1', reason: '   ' }).success).toBe(false);
    expect(parkingRejectSchema.safeParse({ id: 'r1', reason: '잔여 없음' }).success).toBe(true);
  });

  it('checks what the renderer sends for car lookups and approvals', () => {
    expect(parkingCarsQuerySchema.safeParse({ tail: '3456' }).success).toBe(true);
    expect(parkingCarsQuerySchema.safeParse({ tail: '345' }).success).toBe(false);
    expect(parkingCarsQuerySchema.safeParse({ tail: '34a6' }).success).toBe(false);
    expect(parkingApproveInputSchema.safeParse({ id: 'r1', carNumber: '' }).success).toBe(false);
    expect(parkingApproveInputSchema.parse({ id: 'r1', carNumber: ' 12가3456 ' }).carNumber).toBe('12가3456');
  });
});
