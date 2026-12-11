import { TEAM_SPACE_LIMITS } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import {
  cleanBodyInput,
  cleanLineInput,
  commentError,
  counterText,
  postFormErrors,
  postFormRequest,
} from './text-limits';

const L = TEAM_SPACE_LIMITS;

describe('counterText', () => {
  it('shows the length against the limit', () => {
    expect(counterText('회식', 30)).toBe('2 / 30');
    expect(counterText('', 22)).toBe('0 / 22');
  });
});

describe('cleanLineInput', () => {
  it('turns tabs and line breaks into spaces so a one-line field stays one line', () => {
    expect(cleanLineInput('가\t나\r\n다\n라')).toBe('가 나 다 라');
  });

  it('cuts at the limit when one is given', () => {
    expect(cleanLineInput('가나다라', 3)).toBe('가나다');
  });
});

describe('cleanBodyInput', () => {
  it('normalises line breaks and tabs', () => {
    expect(cleanBodyInput('가\r\n나\t다')).toBe('가\n나 다');
  });

  it('drops lines beyond the line limit', () => {
    const lines = Array.from({ length: L.postBodyLinesMax + 2 }, (_, index) => `줄${index}`);

    expect(cleanBodyInput(lines.join('\n')).split('\n')).toHaveLength(L.postBodyLinesMax);
  });

  it('cuts at the character limit, counting line breaks as characters', () => {
    expect(cleanBodyInput('가'.repeat(L.postBodyMax + 5))).toHaveLength(L.postBodyMax);
    expect(cleanBodyInput(`가\n${'나'.repeat(L.postBodyMax)}`)).toHaveLength(L.postBodyMax);
  });

  it('leaves text within the limits untouched', () => {
    expect(cleanBodyInput('1. 고기집\n2. 횟집\n')).toBe('1. 고기집\n2. 횟집\n');
  });
});

describe('postFormErrors and postFormRequest', () => {
  const valid = { title: '12월 팀 회식 장소 투표', body: '회식 장소를\n정하려고 합니다.', notice: true };

  it('accepts a valid post and trims it like the server does', () => {
    expect(postFormErrors(valid)).toEqual({});
    expect(postFormRequest({ ...valid, title: '  제목  ', body: '내용\n\n' })).toEqual({
      title: '제목',
      body: '내용',
      notice: true,
    });
  });

  it('asks for a title and a body', () => {
    expect(postFormErrors({ ...valid, title: '  ', body: '\n' })).toEqual({
      title: '제목을 입력해 주세요.',
      body: '내용을 입력해 주세요.',
    });
    expect(postFormRequest({ ...valid, title: '' })).toBeNull();
  });

  it('rejects a body with too many lines or characters', () => {
    const tooManyLines = Array.from({ length: L.postBodyLinesMax + 1 }, () => '가').join('\n');

    expect(postFormErrors({ ...valid, body: tooManyLines }).body).toBe(`내용은 ${L.postBodyLinesMax}줄 이하여야 합니다.`);
    expect(postFormErrors({ ...valid, body: '가'.repeat(L.postBodyMax + 1) }).body).toBe(
      `내용은 ${L.postBodyMax}자 이하여야 합니다.`,
    );
    expect(postFormErrors({ ...valid, title: '가'.repeat(L.postTitleMax + 1) }).title).toBe(
      `제목은 ${L.postTitleMax}자 이하여야 합니다.`,
    );
  });
});

describe('commentError', () => {
  it('accepts a one-line comment within the limit', () => {
    expect(commentError('2번 한 표 접수!')).toBeNull();
    expect(commentError('가'.repeat(L.commentMax))).toBeNull();
  });

  it('asks for text and enforces the limit', () => {
    expect(commentError('   ')).toBe('댓글을 입력해 주세요.');
    expect(commentError('가'.repeat(L.commentMax + 1))).toBe(`댓글은 ${L.commentMax}자 이하여야 합니다.`);
  });
});
