import { describe, expect, it } from 'vitest';
import {
  CARD_NUMBER_INPUT_MAX,
  cardNumberInput,
  suffixOnlyCardNumber,
  SLACK_TOKEN_EMPTY_MESSAGE,
  SLACK_TOKEN_TOO_LONG_MESSAGE,
  validateSlackToken,
  validateVerifyForm,
} from './forms';

describe('cardNumberInput', () => {
  it('inserts a dash after every four digits while typing', () => {
    expect(cardNumberInput('1')).toBe('1');
    expect(cardNumberInput('1234')).toBe('1234');
    expect(cardNumberInput('12345')).toBe('1234-5');
    expect(cardNumberInput('1234567890123456')).toBe('1234-5678-9012-3456');
  });

  it('tolerates a pasted number with dashes, spaces or other characters', () => {
    expect(cardNumberInput('1234-5678-9012-3456')).toBe('1234-5678-9012-3456');
    expect(cardNumberInput(' 1234 5678 9012 3456 ')).toBe('1234-5678-9012-3456');
    expect(cardNumberInput('카드 1234.5678/9012_3456')).toBe('1234-5678-9012-3456');
  });

  it('keeps at most sixteen digits and never ends with a dash', () => {
    expect(cardNumberInput('12345678901234567890')).toBe('1234-5678-9012-3456');
    expect(cardNumberInput('1234-')).toBe('1234');
    expect(cardNumberInput('')).toBe('');
    expect(cardNumberInput('1234-5678-9012-3456')).toHaveLength(CARD_NUMBER_INPUT_MAX);
  });

  it('is stable when applied to its own output', () => {
    const once = cardNumberInput('123456789');

    expect(cardNumberInput(once)).toBe(once);
  });
});

describe('suffixOnlyCardNumber', () => {
  it('shows only the last four digits', () => {
    expect(suffixOnlyCardNumber('3456')).toBe('****-****-****-3456');
  });
});

describe('validateVerifyForm', () => {
  const valid = { cardLoginId: ' deekee ', cardPassword: ' pass word ', cardNumber: '1234-5678-9012-3456' };

  it('accepts a complete form, trimming the id but never the password, and yields sixteen digits', () => {
    expect(validateVerifyForm(valid)).toEqual({
      ok: true,
      data: { cardLoginId: 'deekee', cardPassword: ' pass word ', cardNumber: '1234567890123456' },
    });
    expect(validateVerifyForm({ ...valid, cardNumber: '1234 5678 9012 3456' }).ok).toBe(true);
  });

  it('reports each empty field', () => {
    const result = validateVerifyForm({ cardLoginId: '  ', cardPassword: '', cardNumber: '' });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.cardLoginId).toBe('우리카드 아이디를 입력해 주세요.');
    expect(result.errors.cardPassword).toBe('우리카드 비밀번호를 입력해 주세요.');
    expect(result.errors.cardNumber).toBe('카드번호 16자리를 숫자로 입력해 주세요.');
  });

  it('requires all sixteen digits of the card number', () => {
    for (const cardNumber of ['3456', '1234-5678-9012-345', '1234-5678-9012-34567', '1234-5678-9012-34a6']) {
      const result = validateVerifyForm({ ...valid, cardNumber });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(Object.keys(result.errors)).toEqual(['cardNumber']);
    }
  });

  it('never echoes the password or the card number in an error', () => {
    const result = validateVerifyForm({ ...valid, cardPassword: 's3cret!'.repeat(20), cardNumber: '9999-8888-7777' });

    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('s3cret!');
    expect(JSON.stringify(result)).not.toContain('9999');
  });
});

describe('validateSlackToken', () => {
  it('accepts a bot token and trims the spaces around it', () => {
    expect(validateSlackToken('  xoxb-123-456-AbCdEf  ')).toEqual({ ok: true, data: { botToken: 'xoxb-123-456-AbCdEf' } });
  });

  it('asks for a token when the field is empty', () => {
    expect(validateSlackToken('   ')).toEqual({ ok: false, message: SLACK_TOKEN_EMPTY_MESSAGE });
  });

  it('rejects anything that is not a bot token', () => {
    for (const raw of ['xoxp-123-456', 'xoxb-', 'xoxb-12 34', 'xoxb-한글', 'token']) {
      const result = validateSlackToken(raw);

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message).toContain('xoxb-');
    }
  });

  it('rejects a token longer than the shared limit', () => {
    expect(validateSlackToken(`xoxb-${'a'.repeat(300)}`)).toEqual({ ok: false, message: SLACK_TOKEN_TOO_LONG_MESSAGE });
  });

  it('never echoes the token in an error', () => {
    expect(JSON.stringify(validateSlackToken('xoxp-secret-value'))).not.toContain('secret-value');
  });
});
