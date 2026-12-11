import { describe, expect, test } from 'vitest';
import { DAY_SEC } from '../../common/mailplug-leave';
import { documentTotal, isDocumentList, toAnnuals, toForms, toDocs, toLeaves, toMe, toPeople, waitingLeaves } from './mapping';

const rawDoc = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 10,
  serial: '휴가-202612-00010',
  employeeId: 7,
  name: '홍길동',
  position: '선임',
  documentFormType: 'annual',
  documentFormName: 'annual',
  status: 'approve',
  duration: 1,
  spendDay: 1,
  approveDateStart: '2026-12-24',
  approveDateEnd: '2026-12-24',
  approveLineList: [{ name: '김하늘' }, { name: '박서연' }],
  formData: { reason: '가족 여행' },
  ...over,
});

describe('toAnnuals', () => {
  test('maps seconds and trims dates', () => {
    const json = { annual: [{ total: 15 * DAY_SEC, used: DAY_SEC, wait: 0, remain: 14 * DAY_SEC, startDate: '2026-01-01', endDate: '2027-01-01T00:00:00' }] };
    expect(toAnnuals(json)).toEqual([
      { from: '2026-01-01', to: '2027-01-01', totalSec: 15 * DAY_SEC, usedSec: DAY_SEC, waitSec: 0, remainSec: 14 * DAY_SEC },
    ]);
  });

  test('shows overuse as a negative remainder even when mailplug reports 0', () => {
    const over = { total: 15 * DAY_SEC, used: 16.5 * DAY_SEC, wait: 0, remain: 0, startDate: '2026-01-01', endDate: '2027-01-01' };
    expect(toAnnuals({ annual: [over] })?.[0]?.remainSec).toBe(-1.5 * DAY_SEC);
    expect(toAnnuals({ annual: [{ ...over, remain: -1.5 * DAY_SEC }] })?.[0]?.remainSec).toBe(-1.5 * DAY_SEC);
  });

  test('returns null when the response has another shape', () => {
    expect(toAnnuals({ annual: 'nope' })).toBeNull();
    expect(toAnnuals(null)).toBeNull();
  });
});

describe('toLeaves', () => {
  test('marks my own leave and names the annual form in Korean', () => {
    const leaves = toLeaves({ value: [rawDoc(), rawDoc({ id: 11, employeeId: 8, duration: 3 })] }, 7);
    expect(leaves).toEqual([
      { id: 10, name: '홍길동', position: '선임', mine: true, form: '연차', from: '2026-12-24', to: '2026-12-24', kind: 'full', state: 'approve' },
      { id: 11, name: '홍길동', position: '선임', mine: false, form: '연차', from: '2026-12-24', to: '2026-12-24', kind: 'pm', state: 'approve' },
    ]);
  });

  test('keeps the name of other leave forms', () => {
    const [leave] = toLeaves({ value: [rawDoc({ documentFormType: 'family', documentFormName: '경조휴가' })] }, 7);
    expect(leave?.form).toBe('경조휴가');
  });

  test('drops entries it cannot read instead of failing the whole list', () => {
    const json = { value: [rawDoc(), { id: 'broken' }, rawDoc({ id: 12, duration: 9 }), rawDoc({ id: 13, status: 'draft' })] };
    expect(toLeaves(json, 7).map((leave) => leave.id)).toEqual([10]);
    expect(toLeaves('nope', 7)).toEqual([]);
  });
});

describe('toDocs', () => {
  test('maps spend, approvers and reason', () => {
    expect(toDocs({ value: [rawDoc({ status: 'wait', duration: 2, spendDay: 0.5 })] })).toEqual([
      {
        id: 10,
        serial: '휴가-202612-00010',
        form: '연차',
        from: '2026-12-24',
        to: '2026-12-24',
        kind: 'am',
        spendSec: DAY_SEC / 2,
        state: 'wait',
        approvers: ['김하늘', '박서연'],
        reason: '가족 여행',
      },
    ]);
  });

  test('tolerates missing optional fields', () => {
    const [doc] = toDocs({ value: [rawDoc({ approveLineList: null, formData: null, spendDay: null, position: null })] });
    expect(doc).toMatchObject({ approvers: [], reason: '', spendSec: 0 });
  });
});

describe('document list helpers', () => {
  test('tell a list from something else and read its total', () => {
    expect(isDocumentList({ value: [], total: 3 })).toBe(true);
    expect(isDocumentList({ nope: true })).toBe(false);
    expect(documentTotal({ value: [], total: 3 })).toBe(3);
    expect(documentTotal({ value: [] })).toBeNull();
  });
});

describe('toPeople', () => {
  test('sorts by name and drops unreadable rows', () => {
    const json = {
      value: [
        { userid: 'zed', name: '최민준', position: '선임', department: '플랫폼팀' },
        { userid: 'abe', name: '김하늘', position: null, department: null },
        { name: '아이디 없음' },
      ],
    };
    expect(toPeople(json)).toEqual([
      { userid: 'abe', name: '김하늘', position: '', department: '' },
      { userid: 'zed', name: '최민준', position: '선임', department: '플랫폼팀' },
    ]);
    expect(toPeople([])).toBeNull();
  });
});

describe('toMe', () => {
  test('reads the first employee row', () => {
    expect(toMe([{ id: 7, name: '홍길동', position: '선임', department: '플랫폼팀' }])).toEqual({
      employeeId: 7,
      name: '홍길동',
      position: '선임',
      department: '플랫폼팀',
    });
    expect(toMe([])).toBeNull();
  });
});

describe('waitingLeaves', () => {
  const me = { employeeId: 7, name: '홍길동', position: '선임', department: '플랫폼팀' };

  test('puts only my waiting documents that touch the month on the calendar', () => {
    const docs = toDocs({
      value: [
        rawDoc({ id: 1, status: 'wait' }),
        rawDoc({ id: 2, status: 'approve' }),
        rawDoc({ id: 3, status: 'wait', approveDateStart: '2026-11-30', approveDateEnd: '2026-12-01' }),
        rawDoc({ id: 4, status: 'wait', approveDateStart: '2027-01-02', approveDateEnd: '2027-01-02' }),
      ],
    });
    const leaves = waitingLeaves(docs, '2026-12', me);
    expect(leaves.map((leave) => leave.id)).toEqual([1, 3]);
    expect(leaves[0]).toMatchObject({ mine: true, name: '홍길동', state: 'wait' });
  });
});

describe('toForms', () => {
  const form = (over: Record<string, unknown> = {}) => ({
    documentFormId: 21471,
    documentFormType: 'annual',
    documentFormName: 'annual',
    documentFormUse: true,
    order: 0,
    unitLegacy: ['full', 'half'],
    ...over,
  });
  const body = (vacation: unknown) => ({ annual: [], vacation });

  test('lists the types in the order of the form, with the names the form shows', () => {
    const json = body([
      form({ documentFormId: 3, documentFormType: 'vacation', documentFormName: 'health leave', order: 8 }),
      form({ documentFormId: 2, documentFormType: 'vacation', documentFormName: '경조휴가', order: 7, unitLegacy: ['full'] }),
      form(),
      form({ documentFormId: 9, documentFormType: 'vacation', documentFormName: '안 쓰는 휴가', order: 1, documentFormUse: false }),
    ]);

    expect(toForms(json)).toEqual([
      { id: 21471, name: '연차', annual: true, half: true },
      { id: 2, name: '경조휴가', annual: false, half: false },
      { id: 3, name: '보건휴가', annual: false, half: true },
    ]);
  });

  test('gives up when an entry cannot be read, because the places would be off', () => {
    expect(toForms(body([form(), { documentFormName: '번호 없는 휴가' }]))).toBeNull();
    expect(toForms({ annual: [] })).toBeNull();
    expect(toForms(null)).toBeNull();
  });
});
