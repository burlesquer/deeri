import type { WelfareAccountDto } from '@deeri/shared';
import { welfareVerifiedReportSchema } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  accountView,
  loginFailuresNotice,
  maskCardLoginId,
  remainingLoginTries,
  unverifyOption,
  verifyFailureMessage,
  BLOCKED_WARNING,
  MANAGER_CANNOT_UNVERIFY_NOTICE,
  UNVERIFY_DETAILS,
  NO_LOCAL_CREDENTIALS_NOTICE,
  STORED_HERE_NOTE,
  VERIFY_DETAILS,
  VERIFY_PROMPT,
  VERIFYING_NOTE,
  type LocalAccountState,
} from './welfare-account';

const AT = '2026-12-09T01:00:00.000Z';
const server = (patch: Partial<WelfareAccountDto> = {}): WelfareAccountDto => ({
  status: 'verified',
  loginFailures: 0,
  verified: { cardLoginIdMasked: 'de****', cardSuffix: '1234', cardNumberMasked: '1234-****-****-1234', verifiedAt: AT },
  lastFailure: null,
  ...patch,
});
const local = (patch: Partial<LocalAccountState> = {}): LocalAccountState => ({
  verifying: false,
  lastFailure: null,
  hasLocalCredentials: true,
  ...patch,
});

describe('maskCardLoginId', () => {
  it('keeps the first two characters and stars the rest', () => {
    expect(maskCardLoginId('deekee01')).toBe('de******');
  });

  it('always shows at least one star, even for very short ids', () => {
    expect(maskCardLoginId('ab')).toBe('ab*');
    expect(maskCardLoginId('a')).toBe('a*');
  });

  it('always satisfies the shared report schema', () => {
    for (const id of ['a', 'ab', 'abc', 'x'.repeat(40), '한글아이디']) {
      const report = { cardLoginIdMasked: maskCardLoginId(id), cardNumber: '1234567890123456' };
      expect(welfareVerifiedReportSchema.safeParse(report).success).toBe(true);
    }
  });
});

describe('remainingLoginTries', () => {
  it('counts down from three and never goes below zero', () => {
    expect(remainingLoginTries(0)).toBe(3);
    expect(remainingLoginTries(1)).toBe(2);
    expect(remainingLoginTries(3)).toBe(0);
    expect(remainingLoginTries(7)).toBe(0);
  });
});

describe('loginFailuresNotice', () => {
  it('counts the failures so far and the tries left before the block', () => {
    expect(loginFailuresNotice(1)).toBe('우리카드 로그인에 1번 실패했습니다. 2번 더 틀리면 수집이 멈춥니다.');
    expect(loginFailuresNotice(2)).toContain('1번 더 틀리면');
  });

  it('says nothing without failures or once the account is blocked', () => {
    expect(loginFailuresNotice(0)).toBeNull();
    expect(loginFailuresNotice(3)).toBeNull();
    expect(loginFailuresNotice(5)).toBeNull();
  });
});

describe('verifyFailureMessage', () => {
  it('tells how many tries are left after a failed login', () => {
    expect(verifyFailureMessage('LOGIN_FAILED', 1)).toBe(
      '아이디 또는 비밀번호가 맞지 않습니다. 2번 더 틀리면 수집이 멈춥니다.',
    );
    expect(verifyFailureMessage('LOGIN_FAILED', 2)).toContain('1번 더 틀리면');
  });

  it('says the collection has stopped once no tries are left', () => {
    expect(verifyFailureMessage('LOGIN_FAILED', 3)).toBe(`아이디 또는 비밀번호가 맞지 않습니다. ${BLOCKED_WARNING}`);
  });

  it('omits the count when the server could not be told about the failure', () => {
    expect(verifyFailureMessage('LOGIN_FAILED', null)).toBe('아이디 또는 비밀번호가 맞지 않습니다.');
  });

  it('has a Korean message for every other reason', () => {
    expect(verifyFailureMessage('CARD_NOT_FOUND', 0)).toContain('끝 4자리');
    expect(verifyFailureMessage('SITE_ERROR', 0)).toContain('우리카드');
    expect(verifyFailureMessage('BROWSER_NOT_FOUND', 0)).toBe('Chrome 또는 Edge가 설치되어 있어야 합니다.');
  });
});

describe('accountView', () => {
  it('passes the server account through and adds whether this PC holds the credentials', () => {
    expect(accountView(server(), local())).toEqual({ ...server(), hasLocalCredentials: true });
    expect(accountView(server(), local({ hasLocalCredentials: false })).hasLocalCredentials).toBe(false);
  });

  it('shows verifying while a local verify runs, whatever the server says', () => {
    expect(accountView(server({ status: 'none', verified: null }), local({ verifying: true })).status).toBe('verifying');
    expect(accountView(server({ status: 'blocked' }), local({ verifying: true })).status).toBe('verifying');
  });

  it('fills lastFailure from the last local attempt only', () => {
    const failure = { reason: 'SITE_ERROR', message: '사이트 오류', at: AT } as const;

    expect(accountView(server(), local({ lastFailure: failure })).lastFailure).toEqual(failure);
    expect(accountView(server({ lastFailure: failure }), local()).lastFailure).toBeNull();
  });

  it('never reports verifying from the server as a running verify on this PC', () => {
    expect(accountView(server({ status: 'verifying' }), local()).status).toBe('verified');
    expect(accountView(server({ status: 'verifying', verified: null }), local()).status).toBe('none');
  });
});

describe('account screen copy', () => {
  it('asks for verification in one plain line', () => {
    expect(VERIFY_PROMPT).toBe('우리카드 계정을 인증해 주세요.');
    expect(STORED_HERE_NOTE).toBe('이 PC에만 저장됩니다');
    expect(VERIFYING_NOTE).toBe('1~2분쯤 걸립니다. 창을 닫아도 계속됩니다.');
  });

  it('keeps the longer explanation to three short lines behind the disclosure', () => {
    expect(VERIFY_DETAILS).toEqual([
      '이 PC에서 우리카드에 로그인해 이용내역을 확인합니다.',
      '아이디와 비밀번호는 서버로 보내지 않습니다.',
      '수집은 Deeri가 켜져 있을 때 이 PC에서 합니다.',
    ]);
  });

  it('tells a PC without stored credentials what to do in two short sentences', () => {
    expect(NO_LOCAL_CREDENTIALS_NOTICE).toBe('이 PC에는 계정이 저장되어 있지 않습니다. 수집하려면 재인증해 주세요.');
  });
});

describe('unverifyOption', () => {
  it('offers the release to a verified member', () => {
    expect(unverifyOption(accountView(server(), local()), false)).toBe('available');
  });

  it('keeps it switched off for the welfare manager, who must hand the role over first', () => {
    expect(unverifyOption(accountView(server(), local()), true)).toBe('manager');
    expect(MANAGER_CANNOT_UNVERIFY_NOTICE).toContain('권한을 다른 팀원에게 넘긴 뒤');
  });

  it('is hidden when this PC has no stored account or the account is blocked, like the other account screens', () => {
    expect(unverifyOption(accountView(server(), local({ hasLocalCredentials: false })), false)).toBe('hidden');
    expect(unverifyOption(accountView(server({ status: 'blocked', loginFailures: 3 }), local()), false)).toBe('hidden');
    expect(unverifyOption(accountView(server({ status: 'blocked', loginFailures: 3 }), local()), true)).toBe('hidden');
  });

  it('is hidden when there is nothing to release or a verification is running', () => {
    expect(unverifyOption(accountView(server({ status: 'none', verified: null }), local()), false)).toBe('hidden');
    expect(unverifyOption(accountView(server({ status: 'blocked', verified: null }), local()), true)).toBe('hidden');
    expect(unverifyOption(accountView(server(), local({ verifying: true })), false)).toBe('hidden');
    expect(unverifyOption(null, false)).toBe('hidden');
  });

  it('the confirmation says what is removed, what stays, and what must be redone', () => {
    expect(UNVERIFY_DETAILS).toHaveLength(4);
    expect(UNVERIFY_DETAILS.join(' ')).toContain('결제내역과 캡처는 그대로');
    expect(UNVERIFY_DETAILS.join(' ')).toContain('전월 잔액을 새로');
  });
});
