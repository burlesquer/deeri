import { describe, expect, it } from 'vitest';
import { matchesCardSuffix, pickCardLink, pickCardOption } from '../src/drivers/wooricard/cardMatch.js';
import { kstToday, resolveDateRange } from '../src/drivers/wooricard/dates.js';
import { buildCall, embedValue } from '../src/drivers/wooricard/embed.js';
import {
  BrowserNotFoundError,
  CardNotFoundError,
  LoginFailedError,
  SiteError,
  toFailure,
} from '../src/drivers/wooricard/errors.js';
import { isAllowedOrigin, isLoginPage, isSessionExpiredUrl } from '../src/drivers/wooricard/pageState.js';
import { cleanCategory, parseGridRows } from '../src/drivers/wooricard/rows.js';
import { redactSecrets } from '../src/lib/redact.js';

describe('resolveDateRange', () => {
  it('ends at today when the month is the month of today', () => {
    expect(resolveDateRange('2026-12', '2026-12-09')).toEqual({
      dateStart: '2026.12.01',
      dateEnd: '2026.12.09',
      monthLabel: '2026년12월',
      monthPrefix: '202612',
    });
  });

  it('ends at the last day for a past month', () => {
    expect(resolveDateRange('2026-11', '2026-12-09').dateEnd).toBe('2026.11.30');
    expect(resolveDateRange('2026-10', '2026-12-09').dateEnd).toBe('2026.10.31');
  });

  it('handles leap and non-leap February', () => {
    expect(resolveDateRange('2028-02', '2028-03-01').dateEnd).toBe('2028.02.29');
    expect(resolveDateRange('2027-02', '2027-03-01').dateEnd).toBe('2027.02.28');
    expect(resolveDateRange('2100-02', '2100-03-01').dateEnd).toBe('2100.02.28');
  });

  it('keeps year and month together across the year boundary', () => {
    expect(resolveDateRange('2026-12', '2027-01-01')).toMatchObject({
      dateStart: '2026.12.01',
      dateEnd: '2026.12.31',
    });
  });

  it('never ends past the last day of the month', () => {
    expect(resolveDateRange('2026-02', '2026-02-31').dateEnd).toBe('2026.02.28');
  });

  it('rejects a malformed month', () => {
    expect(() => resolveDateRange('2026-13', '2026-12-09')).toThrow();
    expect(() => resolveDateRange('12', '2026-12-09')).toThrow();
  });
});

describe('kstToday', () => {
  it('uses the Korean calendar date, not UTC', () => {
    expect(kstToday(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
    expect(kstToday(new Date('2026-12-31T14:59:59Z'))).toBe('2026-12-31');
  });
});

describe('parseGridRows', () => {
  const row = (over: Record<string, unknown>) => ({
    APV_DY_8: '20261203',
    APV_NO_8: '12345678',
    APV_MCH_NM_40: ' 김밥천국 ',
    APV_AM_10: '8000',
    CAN_AM_10: '0',
    ...over,
  });

  it('maps a row to an item with an ISO date and trimmed merchant', () => {
    expect(parseGridRows([row({})], '202612').items).toEqual([
      { approvalNo: '12345678', date: '2026-12-03', merchant: '김밥천국', amount: 8000 },
    ]);
  });

  it('subtracts cancellations and drops rows whose amount is zero or less', () => {
    const { items } = parseGridRows(
      [
        row({ APV_NO_8: 'A', APV_AM_10: '10000', CAN_AM_10: '3000' }),
        row({ APV_NO_8: 'B', APV_AM_10: '5000', CAN_AM_10: '5000' }),
        row({ APV_NO_8: 'C', APV_AM_10: '1000', CAN_AM_10: '4000' }),
        row({ APV_NO_8: 'D', APV_AM_10: '0' }),
      ],
      '202612',
    );
    expect(items.map((it) => [it.approvalNo, it.amount])).toEqual([['A', 7000]]);
  });

  it('keeps only rows of the target month', () => {
    const { items } = parseGridRows(
      [row({ APV_NO_8: 'A', APV_DY_8: '20261130' }), row({ APV_NO_8: 'B' }), row({ APV_NO_8: 'C', APV_DY_8: '20270101' })],
      '202612',
    );
    expect(items.map((it) => it.approvalNo)).toEqual(['B']);
  });

  it('tolerates numeric fields, missing fields and junk rows', () => {
    const { items, droppedWithoutApprovalNo } = parseGridRows(
      [
        row({ APV_AM_10: 12000, CAN_AM_10: undefined, APV_MCH_NM_40: undefined }),
        row({ APV_NO_8: '' }),
        row({ APV_DY_8: '2026120' }),
        null,
        'junk',
      ],
      '202612',
    );
    expect(items).toEqual([{ approvalNo: '12345678', date: '2026-12-03', merchant: '', amount: 12000 }]);
    expect(droppedWithoutApprovalNo).toBe(1);
  });
});

describe('cleanCategory', () => {
  it('strips the numeric code prefix and all whitespace', () => {
    expect(cleanCategory('5811/일반 음식점')).toBe('일반음식점');
    expect(cleanCategory('5811 / 한식  ')).toBe('한식');
    expect(cleanCategory('편의점')).toBe('편의점');
  });

  it('returns null when nothing is left', () => {
    expect(cleanCategory(null)).toBeNull();
    expect(cleanCategory(undefined)).toBeNull();
    expect(cleanCategory('   ')).toBeNull();
    expect(cleanCategory('5811/')).toBeNull();
  });
});

describe('matchesCardSuffix', () => {
  it('matches the last four digits of a card-number-shaped run', () => {
    expect(matchesCardSuffix('5532-****-****-1234', '1234')).toBe(true);
    expect(matchesCardSuffix('5412-34**-****-7890', '7890')).toBe(true);
    expect(matchesCardSuffix('5412345678907890', '7890')).toBe(true);
    expect(matchesCardSuffix('5412 3456 7890 7890', '7890')).toBe(true);
    expect(matchesCardSuffix('5412-34**-****-7890 홍길동(1매)', '7890')).toBe(true);
    expect(matchesCardSuffix('3712-******-12345', '2345')).toBe(true);
  });

  it('tolerates whitespace that markup leaves around the separators', () => {
    expect(matchesCardSuffix('  5532-****-****-\n      1234  ', '1234')).toBe(true);
    expect(matchesCardSuffix('5532 - **** - **** - 1234', '1234')).toBe(true);
  });

  it('does not match a suffix that appears in the middle of the number', () => {
    expect(matchesCardSuffix('1234-5678-9012-3456', '5678')).toBe(false);
    expect(matchesCardSuffix('1234-5678-9012-3456', '9012')).toBe(false);
    expect(matchesCardSuffix('1234 5678 9012 3456', '5678')).toBe(false);
    expect(matchesCardSuffix('1234567890123456', '2345')).toBe(false);
    expect(matchesCardSuffix('5412-34**-****-7890 홍길동(1매)', '5412')).toBe(false);
  });

  it('does not match text that is not shaped like a card number', () => {
    expect(matchesCardSuffix('우리법인카드 7890', '7890')).toBe(false);
    expect(matchesCardSuffix('7890', '7890')).toBe(false);
    expect(matchesCardSuffix('2026.12.09 이용 7890원', '7890')).toBe(false);
    expect(matchesCardSuffix('02-1234-7890', '7890')).toBe(false);
    expect(matchesCardSuffix('2026-12-09 1234', '1234')).toBe(false);
    expect(matchesCardSuffix('승인번호 30007890', '7890')).toBe(false);
    expect(matchesCardSuffix('1234567890123456789012347890', '7890')).toBe(false);
  });

  it('does not match partial overlaps, bad suffixes or empty input', () => {
    expect(matchesCardSuffix('5412-34**-****-7890', '789')).toBe(false);
    expect(matchesCardSuffix('5412-34**-****-7890', '.890')).toBe(false);
    expect(matchesCardSuffix('5412-34**-****-*890', '*890')).toBe(false);
    expect(matchesCardSuffix('', '7890')).toBe(false);
    expect(matchesCardSuffix('전체', '0000')).toBe(false);
  });
});

describe('pickCardOption / pickCardLink', () => {
  const selects = [
    { selectIndex: 0, options: [{ value: '50', text: '50건' }, { value: '100', text: '100건' }] },
    {
      selectIndex: 1,
      options: [
        { value: '', text: '전체' },
        { value: '5412000011112222', text: '5412-****-****-2222 김철수' },
        { value: '5412000033337890', text: '5412-****-****-7890 홍길동' },
      ],
    },
  ];

  it('picks the single option whose number ends with the suffix', () => {
    expect(pickCardOption(selects, '7890')).toEqual({
      kind: 'found',
      selectIndex: 1,
      optionIndex: 2,
      value: '5412000033337890',
    });
  });

  it('reports none when no option ends with the suffix', () => {
    expect(pickCardOption(selects, '1111')).toEqual({ kind: 'none' });
    expect(pickCardOption(selects, '3333')).toEqual({ kind: 'none' });
  });

  it('reports ambiguous when two different options in one select match', () => {
    const twins = [
      {
        selectIndex: 0,
        options: [
          { value: 'a7890', text: '1111-****-****-7890' },
          { value: 'b7890', text: '2222-****-****-7890' },
        ],
      },
    ];
    expect(pickCardOption(twins, '7890')).toEqual({ kind: 'ambiguous' });
  });

  it('picks a link by strict suffix and ignores long container text', () => {
    const links = [
      { index: 0, text: '5412-7890-1111-2222' },
      { index: 3, text: '5412-****-****-7890' },
      { index: 4, text: `${'가'.repeat(200)} 5412-****-****-7890` },
    ];
    expect(pickCardLink(links, '7890')).toEqual({ kind: 'found', index: 3, text: '5412-****-****-7890' });
    expect(pickCardLink(links, '9999')).toEqual({ kind: 'none' });
  });
});

describe('embedValue', () => {
  const evaluate = (source: string): unknown => new Function(`return ${source};`)();

  it('round-trips hostile strings as data', () => {
    const hostile = [
      `a'b"c\\d`,
      `'); alert(1); ('`,
      '</script><script>alert(1)</script>',
      'line1\nline2\r\n\ttab',
      '\u2028\u2029',
      '${process.exit(1)}`',
      '\\',
      "\\'",
      '한글 아이디',
    ];
    for (const value of hostile) {
      expect(evaluate(embedValue(value))).toBe(value);
    }
  });

  it('never emits characters that could close a script or a line', () => {
    const embedded = embedValue('</script>\u2028\u2029<!--');
    expect(embedded).not.toMatch(/[<>\u2028\u2029]/);
  });

  it('builds a call whose arguments stay data', () => {
    const fn = 'function (a, b) { return [a, b, arguments.length]; }';
    const hostile = `x'); globalThis.__pwned = true; ('`;
    expect(evaluate(buildCall(fn, [hostile, { n: 1, list: ['</script>'] }]))).toEqual([
      hostile,
      { n: 1, list: ['</script>'] },
      2,
    ]);
    expect((globalThis as Record<string, unknown>).__pwned).toBeUndefined();
  });
});

describe('isLoginPage', () => {
  const loginUrl = 'https://pc.wooricard.com/dcpc/yh2/bp/bmm/bmm01/H2BMM201S01.do';

  it('is the login page only when the login screen marker and the login form are both present', () => {
    expect(isLoginPage({ url: loginUrl, hasLoginForm: true })).toBe(true);
    expect(isLoginPage({ url: `${loginUrl}?error=1`, hasLoginForm: true })).toBe(true);
  });

  it('does not misread a successful login as the login page', () => {
    // 주소에 login이 들어 있거나(제목에 로그인이 있어도) 로그인 화면 번호가 아니면 로그인 화면이 아니다.
    expect(isLoginPage({ url: 'https://pc.wooricard.com/dcpc/yh2/main/loginComplete.do', hasLoginForm: false })).toBe(false);
    expect(isLoginPage({ url: 'https://pc.wooricard.com/dcpc/yh2/main.do?from=login', hasLoginForm: true })).toBe(false);
    // 화면 번호는 남아 있지만 폼이 사라졌다(넘어가는 중). 실패로 단정하지 않는다.
    expect(isLoginPage({ url: loginUrl, hasLoginForm: false })).toBe(false);
  });
});

describe('isSessionExpiredUrl / isAllowedOrigin', () => {
  it('detects a bounce to the login screen by its marker only', () => {
    expect(isSessionExpiredUrl('https://pc.wooricard.com/x/H2BMM201S01.do')).toBe(true);
    expect(isSessionExpiredUrl('https://pc.wooricard.com/x/H2BCV204S01.do?login=1')).toBe(false);
  });

  it('accepts only the exact origin', () => {
    const origin = 'https://pc.wooricard.com';
    expect(isAllowedOrigin('https://pc.wooricard.com/dcpc/a.do?x=1', origin)).toBe(true);
    expect(isAllowedOrigin('http://pc.wooricard.com/dcpc/a.do', origin)).toBe(false);
    expect(isAllowedOrigin('https://pc.wooricard.com.evil.example/a.do', origin)).toBe(false);
    expect(isAllowedOrigin('https://evil.example/?https://pc.wooricard.com/', origin)).toBe(false);
    expect(isAllowedOrigin('https://pc.wooricard.com:8443/a.do', origin)).toBe(false);
    expect(isAllowedOrigin('https://pc.wooricard.com@evil.example/', origin)).toBe(false);
    expect(isAllowedOrigin('about:blank', origin)).toBe(false);
    expect(isAllowedOrigin('not a url', origin)).toBe(false);
  });
});

describe('toFailure / redactSecrets', () => {
  const secrets = ['hong.gildong', 'p@ss\\w0rd!', '7890'];

  it('maps error classes to failure reasons', () => {
    expect(toFailure(new LoginFailedError(), secrets).reason).toBe('LOGIN_FAILED');
    expect(toFailure(new CardNotFoundError('no card'), secrets).reason).toBe('CARD_NOT_FOUND');
    expect(toFailure(new BrowserNotFoundError(), secrets).reason).toBe('BROWSER_NOT_FOUND');
    expect(toFailure(new SiteError('grid missing'), secrets).reason).toBe('SITE_ERROR');
    expect(toFailure(new Error('Navigation timeout'), secrets).reason).toBe('SITE_ERROR');
    expect(toFailure('weird', secrets)).toEqual({ ok: false, reason: 'SITE_ERROR', detail: 'unknown error' });
  });

  it('never lets credentials into the detail', () => {
    const failure = toFailure(
      new Error(`typed hong.gildong with p@ss\\w0rd! for card 7890 / HONG.GILDONG`),
      secrets,
    );
    expect(failure.detail).not.toContain('hong.gildong');
    expect(failure.detail).not.toContain('HONG.GILDONG');
    expect(failure.detail).not.toContain('p@ss\\w0rd!');
    expect(failure.detail).not.toContain('7890');
  });

  it('caps the detail length', () => {
    expect(toFailure(new Error('x'.repeat(5000)), secrets).detail.length).toBeLessThanOrEqual(300);
  });

  it('redacts case-insensitively and ignores empty secrets', () => {
    expect(redactSecrets('User ABC and abc', ['abc', ''])).toBe('User *** and ***');
  });
});
