import { sanitizeFileNamePart, type LedgerTeam } from './file-name';

/** 자산 취합 관리대장의 파일 이름. (순수 함수) */
const ASSET_LEDGER_EXTENSION = '.xlsx';
const ASSET_LEDGER_SUFFIX = '자산 취합 관리대장';
const FALLBACK_TEAM_NAME = '팀';

const cleanPart = (text: string): string => sanitizeFileNamePart(text).replace(/^_+$/, '');

/**
 * `{부서명}_{팀명}_자산 취합 관리대장.xlsx` (예: 텝섹_제1 보안연구소_자산 취합 관리대장.xlsx).
 * 부서명이 비어 있으면 그 조각을 뺀다. 서버가 같은 모양으로 이름을 내려 주고,
 * 이것은 미리 보여 줄 때와 그 이름을 쓸 수 없을 때의 대비다.
 */
export function assetLedgerFileName(team: LedgerTeam | null | undefined): string {
  const department = cleanPart(team?.department ?? '');
  const name = cleanPart(team?.name ?? '') || FALLBACK_TEAM_NAME;
  const parts = [...(department ? [department] : []), name, ASSET_LEDGER_SUFFIX];
  return `${parts.join('_')}${ASSET_LEDGER_EXTENSION}`;
}
