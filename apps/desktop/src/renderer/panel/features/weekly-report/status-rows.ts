import type { WeeklyReportEntryDto, WeeklyReportStatusDto } from '@deeri/shared';
import { DIRECT_LABEL, entryStatusText, summaryLine } from './entry-rows';

/** 현황 화면의 줄과 쪽. (순수 계산) 사람별과 프로젝트별 모두 왼쪽에 묶음, 오른쪽에 업무 줄들을 둔다. */
export type StatusMember = WeeklyReportStatusDto['members'][number];
export type StatusView = 'people' | 'projects';

export interface StatusLine {
  key: string;
  /** 사람별이면 프로젝트 이름, 프로젝트별이면 닉네임 */
  label: string;
  summary: string;
  status: string;
  member: StatusMember;
  entry: WeeklyReportEntryDto;
}

export interface StatusBlock {
  key: string;
  title: string;
  note: string;
  /** 사람별일 때 그 사람. 프로젝트별이면 null */
  member: StatusMember | null;
  lines: readonly StatusLine[];
}

const lineOf = (member: StatusMember, entry: WeeklyReportEntryDto, label: string): StatusLine => ({
  key: entry.id,
  label,
  summary: summaryLine(entry),
  status: entryStatusText(entry),
  member,
  entry,
});

export const personBlocks = (members: readonly StatusMember[]): readonly StatusBlock[] =>
  members.map((member) => ({
    key: member.userId,
    title: member.nickname,
    note: '',
    member,
    lines: member.entries.map((entry) => lineOf(member, entry, entry.projectName)),
  }));

/** 직접 입력한 것은 이름이 같으면(대소문자 무시) 한 프로젝트로 본다: 서버의 정리와 같은 규칙이다. */
const projectKey = (entry: WeeklyReportEntryDto): string => entry.projectId ?? `direct:${entry.projectName.trim().toLowerCase()}`;

export function projectBlocks(members: readonly StatusMember[]): readonly StatusBlock[] {
  const lines = members.flatMap((member) => member.entries.map((entry) => lineOf(member, entry, member.nickname)));
  const keys = [...new Set(lines.map((line) => projectKey(line.entry)))];
  const blocks = keys.map((key) => {
    const own = lines.filter((line) => projectKey(line.entry) === key);
    const direct = own[0]?.entry.projectId === null;
    const people = new Set(own.map((line) => line.member.userId)).size;
    return {
      key,
      title: own[0]?.entry.projectName ?? '',
      note: `${people}명${direct ? ` · ${DIRECT_LABEL}` : ''}`,
      member: null,
      lines: own,
      direct,
    };
  });
  return [...blocks.filter((block) => !block.direct), ...blocks.filter((block) => block.direct)].map(
    ({ direct: _direct, ...block }) => block,
  );
}

export function statusTitle(members: readonly StatusMember[], view: StatusView): string {
  const entries = members.reduce((sum, member) => sum + member.entries.length, 0);
  const groups = view === 'people' ? `팀원 ${members.length}명` : `프로젝트 ${projectBlocks(members).length}개`;
  return `${groups} · 업무 ${entries}건`;
}

/** 치수는 weekly-report.css의 .weekly-status-*와 맞춘다. 창 높이 590에서 목록에 남는 높이다. */
const PAGE_HEIGHT = 420;
const LINE_HEIGHT = 35;
const BLOCK_MIN_HEIGHT = 60;
const BLOCK_BORDER = 3;
const LINES_PER_PAGE = Math.floor((PAGE_HEIGHT - BLOCK_BORDER) / LINE_HEIGHT);

const blockHeight = (block: StatusBlock): number =>
  Math.max(BLOCK_MIN_HEIGHT, block.lines.length * LINE_HEIGHT) + BLOCK_BORDER;

/** 한 쪽보다 긴 묶음은 같은 이름으로 나눈다. */
function splitBlock(block: StatusBlock): readonly StatusBlock[] {
  if (block.lines.length <= LINES_PER_PAGE) return [block];
  const count = Math.ceil(block.lines.length / LINES_PER_PAGE);
  return Array.from({ length: count }, (_, index) => ({
    ...block,
    key: `${block.key}:${index}`,
    lines: block.lines.slice(index * LINES_PER_PAGE, (index + 1) * LINES_PER_PAGE),
  }));
}

export function statusPages(blocks: readonly StatusBlock[]): readonly (readonly StatusBlock[])[] {
  const { pages, page } = blocks.flatMap(splitBlock).reduce<{
    pages: readonly (readonly StatusBlock[])[];
    page: readonly StatusBlock[];
    used: number;
  }>(
    (state, block) => {
      const height = blockHeight(block);
      return state.page.length > 0 && state.used + height > PAGE_HEIGHT
        ? { pages: [...state.pages, state.page], page: [block], used: height }
        : { ...state, page: [...state.page, block], used: state.used + height };
    },
    { pages: [], page: [], used: 0 },
  );
  return [...pages, page];
}
