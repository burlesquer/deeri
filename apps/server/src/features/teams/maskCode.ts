import { LIMITS } from '@deeri/shared';

const VISIBLE_CHARACTERS = 2;
const MASK_CHARACTER = '*';

/**
 * 팀 코드는 그 팀의 멤버만 볼 수 있다. 멤버가 아닌 사람에게 보여 줄 때는 반드시 이 함수를 거친다.
 * 앞 두 글자만 남기고 나머지는 가린다. 결과 길이는 항상 팀 코드 길이와 같다. 예: "K52NZX" → "K5****"
 */
export function maskTeamCode(code: string): string {
  return code.slice(0, VISIBLE_CHARACTERS).padEnd(LIMITS.teamCodeLength, MASK_CHARACTER);
}
