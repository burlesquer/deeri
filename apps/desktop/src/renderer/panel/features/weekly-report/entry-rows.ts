import type { WeeklyReportEntryDto } from '@deeri/shared';

/** 업무 한 건을 목록의 한 줄로 줄여 쓰는 문구. (순수 계산) */
export const DIRECT_LABEL = '직접 입력';

/** 줄 앞의 글머리(-, *, ·, 1.)와 대괄호를 걷어 낸다: "[모바일 출입증]" → "모바일 출입증" */
const bare = (line: string): string =>
  line
    .trim()
    .replace(/^(?:[-*·•]|\d+[.)])\s*/, '')
    .replace(/^\[([^\]]+)\]\s*/, '$1 ')
    .trim();

function firstLine(text: string): string {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const first = lines[0];
  if (first === undefined) return '';
  return lines.length > 1 ? `${bare(first)} 외` : bare(first);
}

/** 이번 주 한 일의 첫 줄. 이번 주 것이 없으면 다음 주 할 일의 첫 줄 */
export function summaryLine(entry: Pick<WeeklyReportEntryDto, 'now' | 'next'>): string {
  const now = firstLine(entry.now);
  if (now !== '') return now;
  const next = firstLine(entry.next);
  return next === '' ? '' : `다음 주: ${next}`;
}

/** '진행 중 70%', '완료' */
export const entryStatusText = ({ status, progress }: Pick<WeeklyReportEntryDto, 'status' | 'progress'>): string =>
  `${status === 'done' ? '완료' : '진행 중'}${progress === null ? '' : ` ${progress}%`}`;

/** 내 업무 줄의 둘째 줄 조각들 */
export const entryMeta = (entry: WeeklyReportEntryDto): readonly string[] =>
  [entry.projectId === null ? DIRECT_LABEL : '', summaryLine(entry), entryStatusText(entry)].filter((part) => part !== '');
