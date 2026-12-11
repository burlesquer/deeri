import { describe, expect, it } from 'vitest';
import { errorLines, fail, NETWORK_ERROR_DEV_HINT, NETWORK_ERROR_MESSAGE, networkFailure } from './result';

const errorOf = (result: ReturnType<typeof fail>) => {
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

describe('errorLines', () => {
  it('adds the server hint under a connection failure in a development run', () => {
    expect(errorLines(errorOf(networkFailure()), true)).toEqual([NETWORK_ERROR_MESSAGE, NETWORK_ERROR_DEV_HINT]);
    expect(NETWORK_ERROR_DEV_HINT).toBe(
      '서버가 꺼져 있을 수 있습니다. (개발 중이라면 npm run dev:server 를 먼저 실행하세요)',
    );
  });

  it('keeps the single generic line in a packaged build', () => {
    expect(errorLines(errorOf(networkFailure()), false)).toEqual([NETWORK_ERROR_MESSAGE]);
  });

  it('shows server errors such as ALREADY_IN_TEAM as their own message only', () => {
    const error = errorOf(fail('ALREADY_IN_TEAM', '이미 팀에 속해 있습니다.'));

    expect(errorLines(error, true)).toEqual(['이미 팀에 속해 있습니다.']);
    expect(errorLines(error, false)).toEqual(['이미 팀에 속해 있습니다.']);
  });
});
