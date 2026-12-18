import { describe, expect, it } from 'vitest';
import { fitInput, type InputLimits } from './visible-lines';

/** 한 줄에 5자씩 접히는 화면 */
const countLines = (text: string): number =>
  text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 5)), 0);
const limits: InputLimits = { chars: 14, lines: 3, countLines };

describe('fitInput', () => {
  it('normalises line breaks and tabs', () => {
    expect(fitInput('', '가\r\n나\t다', limits)).toBe('가\n나 다');
  });

  it('leaves text within the limits untouched, including a trailing empty line', () => {
    expect(fitInput('가\n나', '가\n나\n', limits)).toBe('가\n나\n');
  });

  it('counts wrapped lines, not only line breaks', () => {
    const full = '가나다라마바\n사';

    expect(fitInput(full, `${full}\n`, limits)).toBe(full);
  });

  it('cuts pasted text at the character limit', () => {
    expect(fitInput('', '가'.repeat(30), limits)).toBe('가'.repeat(14));
  });

  it('cuts pasted text at the line limit', () => {
    expect(fitInput('', '1\n2\n3\n4\n5', limits)).toBe('1\n2\n3');
  });

  it('keeps the text after the cursor when an insertion in the middle does not fit', () => {
    expect(fitInput('1\n2\n끝', '1\n\n2\n끝', limits)).toBe('1\n2\n끝');
    expect(fitInput('가나\n끝', '가XXXXXXXXXXXXXX나\n끝', limits)).toBe('가XXXXXXXX나\n끝');
  });

  it('only lets text that is already too long get shorter', () => {
    const long = '1\n2\n3\n4\n5';

    expect(fitInput(long, '1\n2\n3\n4', limits)).toBe('1\n2\n3\n4');
    expect(fitInput(long, `${long}6`, limits)).toBe(long);
  });

  it('never splits an emoji', () => {
    expect(fitInput('가'.repeat(13), `${'가'.repeat(13)}😀`, limits)).toBe('가'.repeat(13));
    // 😀와 😁는 앞 절반이 같다.
    const nearlyFull = `😀${'가'.repeat(11)}`;
    expect(fitInput(nearlyFull, `😁${nearlyFull}`, limits)).toBe(nearlyFull);
  });
});
