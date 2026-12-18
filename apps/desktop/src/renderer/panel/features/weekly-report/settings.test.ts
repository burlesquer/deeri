import { WEEKLY_REPORT_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { checkName, moveItem, upsertItem } from './option-edits';

const LIST = [
  { id: 'a', name: '개발' },
  { id: 'b', name: '운영' },
  { id: 'c', name: '연구' },
];

describe('option edits', () => {
  it('moves an item up and down without touching the original', () => {
    expect(moveItem(LIST, 2, -1).map((item) => item.id)).toEqual(['a', 'c', 'b']);
    expect(moveItem(LIST, 0, 1).map((item) => item.id)).toEqual(['b', 'a', 'c']);
    expect(moveItem(LIST, 0, -1)).toEqual(LIST);
    expect(moveItem(LIST, 2, 1)).toEqual(LIST);
    expect(LIST.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('adds at the end and replaces in place', () => {
    const named: readonly { id: string | null; name: string }[] = LIST;
    expect(upsertItem(named, null, { id: null, name: '공통' }).at(-1)).toEqual({ id: null, name: '공통' });
    expect(upsertItem(LIST, 1, { id: 'b', name: '지원' })[1]).toEqual({ id: 'b', name: '지원' });
  });

  it('checks the name like the server does', () => {
    const rule = { noun: '구분 이름', max: WEEKLY_REPORT_LIMITS.kindNameMax };
    expect(checkName('  ', LIST, null, rule)).toBe('구분 이름을 입력해 주세요.');
    expect(checkName('가'.repeat(11), LIST, null, rule)).toBe('구분 이름은 10자 이하여야 합니다.');
    expect(checkName(' 운영 ', LIST, null, rule)).toBe('같은 이름이 있습니다.');
    expect(checkName('운영', LIST, 1, rule)).toBeNull();
    expect(checkName('지원', LIST, null, rule)).toBeNull();
    expect(checkName('QA', [{ name: 'qa' }], null, rule)).toBe('같은 이름이 있습니다.');
  });
});
