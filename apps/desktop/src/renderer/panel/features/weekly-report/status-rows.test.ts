import type { WeeklyReportEntryDto, WeeklyReportStatusDto } from '@deeri/shared';
import { describe, expect, it } from 'vitest';
import { personBlocks, projectBlocks, statusPages, statusTitle } from './status-rows';

type Member = WeeklyReportStatusDto['members'][number];
const entry = (id: string, projectName: string, projectId: string | null = projectName): WeeklyReportEntryDto => ({
  id, projectId, projectName, now: `${id} 한 일`, next: '', status: 'doing', progress: null, issue: '',
});
const member = (nickname: string, entries: WeeklyReportEntryDto[], name: string | null = null): Member => ({
  userId: nickname,
  nickname,
  name,
  character: { body: 0, hat: 0, face: 0, neck: 0 } as Member['character'],
  status: 'pending',
  signedAt: null,
  askedAgain: false,
  entryCount: entries.length,
  left: false,
  entries,
});
const MEMBERS = [
  member('도토리', [entry('1', '출입'), entry('2', '점검')], '김도담'),
  member('호두', [entry('3', '출입'), entry('4', '교육', null), entry('5', '출입')]),
  member('은행', []),
];

describe('status blocks', () => {
  it('lists every person, even with nothing written', () => {
    const blocks = personBlocks(MEMBERS);
    expect(blocks.map((block) => [block.key, block.lines.length])).toEqual([['도토리', 2], ['호두', 3], ['은행', 0]]);
    expect(blocks[0]!.lines[0]).toMatchObject({ label: '출입', summary: '1 한 일', status: '진행 중' });
  });

  it('groups by project in the order they appear, typed-in ones last', () => {
    const blocks = projectBlocks(MEMBERS);
    expect(blocks.map((block) => [block.title, block.note, block.lines.map((line) => line.label)])).toEqual([
      ['출입', '2명', ['도토리', '호두', '호두']],
      ['점검', '1명', ['도토리']],
      ['교육', '1명 · 직접 입력', ['호두']],
    ]);
  });

  it('counts people or projects', () => {
    expect(statusTitle(MEMBERS, 'people')).toBe('팀원 3명 · 업무 5건');
    expect(statusTitle(MEMBERS, 'projects')).toBe('프로젝트 3개 · 업무 5건');
  });
});

describe('statusPages', () => {
  it('turns the page before a block that does not fit', () => {
    const blocks = personBlocks([
      member('가', Array.from({ length: 6 }, (_, index) => entry(`a${index}`, '출입'))),
      member('나', Array.from({ length: 7 }, (_, index) => entry(`b${index}`, '출입'))),
      member('다', []),
    ]);
    expect(statusPages(blocks).map((page) => page.map((block) => block.key))).toEqual([['가'], ['나', '다']]);
  });

  it('splits a project with more lines than a page', () => {
    const crowd = Array.from({ length: 25 }, (_, index) => member(`p${index}`, [entry(`e${index}`, '출입')]));
    const pages = statusPages(projectBlocks(crowd));
    expect(pages.length).toBe(3);
    expect(pages.flat().reduce((sum, block) => sum + block.lines.length, 0)).toBe(25);
    expect(new Set(pages.flat().map((block) => block.title))).toEqual(new Set(['출입']));
  });

  it('always has one page', () => {
    expect(statusPages([])).toEqual([[]]);
  });
});
