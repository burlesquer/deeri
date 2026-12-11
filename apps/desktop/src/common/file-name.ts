/**
 * 내려받는 파일의 이름 다듬기. (순수 함수)
 * 서버가 준 이름도 외부 입력이므로, 저장 창에 넣기 전에 메인 프로세스가 한 번 더 거른다.
 */
const LEDGER_EXTENSION = '.xlsx';
const LEDGER_SUFFIX = '복리후생비';
const FALLBACK_TEAM_NAME = '팀';
const STEM_MAX_LENGTH = 100;

/** Windows가 파일 이름에 허용하지 않는 글자와 제어 문자 */
const FORBIDDEN_CHARS = /[<>:"/\\|?*\u0000-\u001f\u007f]+/g;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const EDGE_DOTS_AND_SPACES = /^[.\s]+|[.\s]+$/g;

/** 파일 이름의 한 조각(팀 이름 등)에서 쓸 수 없는 글자를 밑줄로 바꾼다. */
export function sanitizeFileNamePart(text: string): string {
  return text.replace(FORBIDDEN_CHARS, '_').replace(/\s+/g, ' ').replace(EDGE_DOTS_AND_SPACES, '');
}

const lastSegment = (path: string): string => path.split(/[/\\]/).at(-1) ?? '';

const stripExtension = (name: string, extension: string): string =>
  name.toLowerCase().endsWith(extension) ? name.slice(0, -extension.length) : name;

/**
 * 안전한 파일 이름을 만든다: 경로를 떼고, 금지 글자를 바꾸고, 확장자를 강제하고, 길이를 제한한다.
 * 쓸 만한 이름이 남지 않으면 fallback을 쓴다.
 */
export function sanitizeFileName(name: string, fallback: string, extension: string = LEDGER_EXTENSION): string {
  const base = lastSegment(name).replace(FORBIDDEN_CHARS, '_').trim();
  const stem = sanitizeFileNamePart(stripExtension(base, extension)).slice(0, STEM_MAX_LENGTH);
  if (!stem) return fallback;
  return `${RESERVED_NAMES.test(stem) ? `_${stem}` : stem}${extension}`;
}

/** 장부 파일 이름에 들어가는 팀 정보 */
export interface LedgerTeam {
  name: string;
  /** 부서명. 비어 있으면 이름에서 빠진다. */
  department?: string | null;
}

const cleanPart = (text: string): string => sanitizeFileNamePart(text).replace(/^_+$/, '');

/**
 * 월별 장부 파일 이름: `{YYYY}년_{M}월_{부서명}_{팀명}_복리후생비.xlsx`
 * (예: 2026년_1월_텝섹_보안연구소_복리후생비.xlsx). 달은 0을 채우지 않고, 부서명이 비어 있으면 그 조각을 뺀다.
 * 서버가 같은 모양으로 이름을 내려 주고, 이것은 미리 보여 줄 때와 그 이름을 쓸 수 없을 때의 대비다. month는 'YYYY-MM'.
 */
export function ledgerFileName(month: string, team: LedgerTeam | null | undefined): string {
  const [year = '', mm = ''] = month.split('-');
  const department = cleanPart(team?.department ?? '');
  const name = cleanPart(team?.name ?? '') || FALLBACK_TEAM_NAME;
  const parts = [`${year}년`, `${Number(mm)}월`, ...(department ? [department] : []), name, LEDGER_SUFFIX];
  return `${parts.join('_')}${LEDGER_EXTENSION}`;
}
