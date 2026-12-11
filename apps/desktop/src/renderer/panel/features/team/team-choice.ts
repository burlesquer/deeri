import { teamCodeSchema } from '@deeri/shared';

/** 팀이 없는 사람이 팀을 얻는 방법. 한 번에 하나만 고른다. */
export const TEAM_MODES = ['find', 'code', 'create'] as const;
export type TeamMode = (typeof TEAM_MODES)[number];

export const TEAM_MODE_LABELS: Readonly<Record<TeamMode, string>> = {
  find: '부서·팀 찾기',
  code: '팀 코드로 요청',
  create: '새 팀 만들기',
};

/** 입력한 코드를 정리해(공백 제거, 대문자) 형식이 맞으면 돌려준다. */
export function normalizeTeamCode(raw: string): string | null {
  const parsed = teamCodeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const MASK = /\*+$/;

/** 가려진 팀 코드("K5****")를 화면 낭독기가 읽을 말로 바꾼다. */
export function maskedCodeLabel(maskedCode: string): string {
  const shown = maskedCode.replace(MASK, '');
  return shown ? `팀 코드 ${shown}로 시작` : '팀 코드 비공개';
}
