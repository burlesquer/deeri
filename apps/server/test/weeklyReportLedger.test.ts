import type ExcelJS from 'exceljs';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { buildFinalLedger, finalSheetNames } from '../src/features/weekly-report/finalLedger.js';
import { dataOf, errorCodeOf, teamInvariantViolations } from './helpers/testApp.js';
import { DAY } from './helpers/welfare.js';
import {
  addEntry,
  compile,
  compileAll,
  createWeeklyTeam,
  DEADLINE,
  goTo,
  ledger,
  makeProjects,
  openLedger,
  putCompile,
  requestCollection,
  THIS_WEEK,
  type WeeklyTeam,
} from './helpers/weeklyReport.js';

let team: WeeklyTeam;
beforeEach(async () => {
  team = await createWeeklyTeam();
  await makeProjects(team.ctx, mgr(), [{ name: '출입 관리', kind: '개발' }, { name: '시설 점검', kind: '운영' }]);
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const mgr = () => team.manager.token;
const mem = () => team.member.token;
const rowOf = (sheet: ExcelJS.Worksheet | undefined, row: number, columns: number): unknown[] =>
  Array.from({ length: columns }, (_, i) => sheet?.getRow(row).getCell(i + 1).value ?? null);
const fillOf = (cell: ExcelJS.Cell | undefined): string | undefined => {
  const fill = cell?.fill;
  return fill?.type === 'pattern' ? fill.fgColor?.argb : undefined;
};

const writeWeek = async () => {
  dataOf(await addEntry(team.ctx, mgr(), { projectName: '시설 점검', now: '=1+1', next: '', progress: null, status: 'done' }));
  dataOf(await addEntry(team.ctx, mem(), { projectName: '출입 관리', now: '첫 줄\n둘째 줄\n셋째 줄', issue: '단말 교체' }));
  dataOf(await addEntry(team.ctx, mem(), { projectName: '시설 점검', progress: null }));
};

describe('the file of each person', () => {
  test('waits for something to be written', async () => {
    expect(errorCodeOf(await ledger(team.ctx, mgr(), 'detail'))).toBe('WEEKLY_REPORT_LEDGER_NOT_READY');
    goTo(team.ctx, DEADLINE);
    expect(errorCodeOf(await ledger(team.ctx, mgr(), 'detail'))).toBe('WEEKLY_REPORT_LEDGER_NOT_READY');
  });

  test('has what everyone wrote, as they wrote it', async () => {
    await writeWeek();
    dataOf(await requestCollection(team.ctx, mgr()));
    goTo(team.ctx, DEADLINE + 5 * DAY);

    const dto = dataOf(await ledger(team.ctx, mgr(), 'detail', THIS_WEEK));
    const workbook = await openLedger(dto);
    const sheet = workbook.getWorksheet('주간보고');

    expect(dto.fileName).toBe('테스트본부_픽셀팀_주간보고_상세_20261218.xlsx');
    expect(workbook.worksheets).toHaveLength(1);
    expect([sheet?.getCell('A1').value, sheet?.getCell('E1').value]).toEqual([
      '26년 12월 14일(월) ~ 12월 18일(금)',
      '26년 12월 21일(월) ~ 12월 25일(금)',
    ]);
    expect(rowOf(sheet, 2, 6)).toEqual(['이름', '프로젝트', '진행사항(작업내용)', '진행상태', '차주 계획', '특이사항(이슈)']);
    // 특이사항은 다음 주 날짜 아래에 놓이지 않는다: 제목이 날짜 줄까지 걸친다.
    expect([sheet?.getCell('F1').value, sheet?.getCell('F2').master.address, sheet?.getCell('E1').isMerged]).toEqual([
      '특이사항(이슈)',
      'F1',
      false,
    ]);
    expect(fillOf(sheet?.getCell('F1'))).toBe('FFCAEDFB');
    expect([fillOf(sheet?.getCell('A1')), fillOf(sheet?.getCell('A2'))]).toEqual(['FFD9D9D9', 'FFCAEDFB']);
    expect(rowOf(sheet, 3, 6)).toEqual(['Name manager', '시설 점검', '=1+1', '완료', null, null]);
    expect(rowOf(sheet, 4, 6)).toEqual(['Name member', '출입 관리', '첫 줄\n둘째 줄\n셋째 줄', '진행중 (70%)', ' - 현장 시험', '단말 교체']);
    expect(rowOf(sheet, 5, 4).slice(1)).toEqual(['시설 점검', ' - 조회 화면 추가', '진행중']);
    expect(sheet?.getCell('A5').isMerged).toBe(true);
    expect(sheet?.getCell('C4').alignment?.wrapText).toBe(true);
    expect(sheet?.getRow(4).height ?? 0).toBeGreaterThan(sheet?.getRow(5).height ?? 0);
  });
});

describe('the final file', () => {
  test('waits until everything is compiled', async () => {
    await writeWeek();
    goTo(team.ctx, DEADLINE);
    expect(errorCodeOf(await ledger(team.ctx, mgr(), 'final'))).toBe('WEEKLY_REPORT_LEDGER_NOT_READY');
  });

  test('has a sheet of kinds and one sheet per project: the table of the detail file, a row per person with what the manager wrote', async () => {
    await writeWeek();
    // 목록에 없는 이름을 직접 적은 프로젝트도 그 이름으로 시트가 생긴다.
    dataOf(await addEntry(team.ctx, mgr(), { projectName: '새 업무', now: '직접 적은 글' }));
    await compileAll(team.ctx, mgr());
    dataOf(await requestCollection(team.ctx, mgr()));
    goTo(team.ctx, DEADLINE);

    const dto = dataOf(await ledger(team.ctx, mgr(), 'final'));
    const workbook = await openLedger(dto);

    expect(dto.fileName).toBe('주간보고_20261218.xlsx');
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['통합', '출입 관리', '시설 점검', '새 업무']);
    const all = workbook.getWorksheet('통합');
    expect(all?.getCell('A1').value).toBe('테스트본부 - 주간보고서');
    expect(all?.getCell('A1').font).toMatchObject({ name: '맑은 고딕', bold: true, size: 25 });
    expect(rowOf(all, 2, 3)).toEqual(['구분', '금주(26.12.14 ~ 26.12.18)', '차주(26.12.21 ~ 26.12.25)']);
    expect(all?.getCell('A2').font).toMatchObject({ bold: true, size: 16 });
    expect(fillOf(all?.getCell('A2'))).toBe('FF92CDDC');
    expect(all?.getCell('B3').border?.top?.style).toBe('medium');
    expect([rowOf(all, 3, 3), rowOf(all, 4, 3), rowOf(all, 5, 3)]).toEqual([
      ['개발', '개발 요약 금주', '개발 요약 차주'],
      ['운영', '운영 요약 금주', '운영 요약 차주'],
      [null, null, null],
    ]);
    const gate = workbook.getWorksheet('출입 관리');
    expect([gate?.getCell('A1').value, gate?.getCell('E1').value]).toEqual([
      '26년 12월 14일(월) ~ 12월 18일(금)',
      '26년 12월 21일(월) ~ 12월 25일(금)',
    ]);
    expect(rowOf(gate, 2, 6)).toEqual(['이름', '프로젝트', '진행사항(작업내용)', '진행상태', '차주 계획', '특이사항(이슈)']);
    expect(gate?.getCell('F1').value).toBe('특이사항(이슈)');
    // 글은 관리자가 고친 것이고, 진행상태는 팀원이 적은 그대로다.
    expect(rowOf(gate, 3, 6)).toEqual([
      'Name member',
      '출입 관리',
      '출입 관리 member_1 정리한 금주',
      '진행중 (70%)',
      '출입 관리 member_1 정리한 차주',
      null,
    ]);
    expect(rowOf(gate, 4, 6)).toEqual([null, null, null, null, null, null]);
    // 여러 사람이 적은 프로젝트는 사람마다 한 줄이다.
    const facility = workbook.getWorksheet('시설 점검');
    expect([rowOf(facility, 3, 4), rowOf(facility, 4, 4)]).toEqual([
      ['Name manager', '시설 점검', '시설 점검 manager_1 정리한 금주', '완료'],
      ['Name member', '시설 점검', '시설 점검 member_1 정리한 금주', '진행중'],
    ]);
  });

  test('a kind with nothing in it is left out of the first sheet', async () => {
    await writeWeek();
    await compileAll(team.ctx, mgr());
    dataOf(await requestCollection(team.ctx, mgr()));
    const dto = await compile(team.ctx, mgr());
    const summary = dto.summaries.find((item) => item.kindId === dto.kinds.find((kind) => kind.name === '운영')?.id);
    dataOf(
      await putCompile(team.ctx, mgr(), 'summary', { kindId: summary?.kindId, now: ' ', next: '', source: summary?.source, done: true }),
    );
    goTo(team.ctx, DEADLINE);

    const all = (await openLedger(dataOf(await ledger(team.ctx, mgr(), 'final')))).getWorksheet('통합');

    expect([rowOf(all, 3, 1), rowOf(all, 4, 1)]).toEqual([['개발'], [null]]);
  });
});

test('a file kept from when a project was one text still opens: one row, no status', async () => {
  const kept = { name: '출입 관리', people: ['Name manager', 'Name member'], now: '합쳐 쓴 금주', next: '합쳐 쓴 차주', issue: '이슈' };
  const base64 = (await buildFinalLedger({ week: THIS_WEEK, title: '팀', kinds: [], projects: [kept] })).toString('base64');

  const sheet = (await openLedger({ fileName: 'x.xlsx', base64 })).getWorksheet('출입 관리');

  expect(rowOf(sheet, 3, 6)).toEqual(['Name manager, Name member', '출입 관리', '합쳐 쓴 금주', null, '합쳐 쓴 차주', '이슈']);
  expect(rowOf(sheet, 4, 1)).toEqual([null]);
});

describe('sheet names', () => {
  test('are cut to 31 characters, cleaned, and never the same', () => {
    const long = '가'.repeat(31);
    expect(finalSheetNames(['통합', 'A/B*C', 'app', 'APP', "'따옴표'", '', `${long}나`, `${long}다`, 'History'])).toEqual([
      '통합 (2)',
      'A_B_C',
      'app',
      'APP (2)',
      '따옴표',
      '프로젝트',
      long,
      `${'가'.repeat(27)} (2)`,
      'History_',
    ]);
  });
});
