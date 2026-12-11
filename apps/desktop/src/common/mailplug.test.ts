import { describe, expect, test } from 'vitest';
import { firstError } from './validation';
import { LINE_REPEAT_MESSAGE, mailplugApplySchema, mailplugLineSchema, type MailplugPerson } from './mailplug';

const person = (userid: string): MailplugPerson => ({ userid, name: userid, position: '선임', department: '플랫폼팀' });
const apply = (over: Record<string, unknown> = {}) => ({
  formId: 1,
  kind: 'full',
  from: '2026-12-28',
  to: '2026-12-28',
  reason: '',
  approvers: [person('a')],
  references: [],
  ...over,
});

describe('the approval line', () => {
  test('one person may be both an approver and a reference, as mailplug allows', () => {
    expect(firstError(mailplugApplySchema, apply({ references: [person('a')] }))).toBeNull();
    expect(firstError(mailplugLineSchema, { approvers: [person('a')], references: [person('a')] })).toBeNull();
  });

  test('the same person cannot be listed twice in one role', () => {
    expect(firstError(mailplugApplySchema, apply({ approvers: [person('a'), person('a')] }))).toBe(LINE_REPEAT_MESSAGE);
    expect(firstError(mailplugLineSchema, { approvers: [], references: [person('b'), person('b')] })).toBe(LINE_REPEAT_MESSAGE);
  });
});
