import ExcelJS from 'exceljs';
import { describe, expect, test } from 'vitest';
import { buildAssetLedger } from '../src/features/assets/ledger.js';
import { buildDetailLedger } from '../src/features/weekly-report/detailLedger.js';
import { buildFinalLedger } from '../src/features/weekly-report/finalLedger.js';
import { buildLedger } from '../src/features/welfare/ledger.js';
import { addSheetWithView, wrappedLines } from '../src/lib/xlsx.js';

const open = async (buffer: Buffer): Promise<ExcelJS.Workbook> => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  return workbook;
};

describe('every sheet carries a view', () => {
  // 보기가 없으면 화면 배율이 125%인 PC의 엑셀이 줄 높이를 0.8배로 열어 글이 잘린다.
  test('a sheet made with the helper has one view', () => {
    const sheet = addSheetWithView(new ExcelJS.Workbook(), '시트');

    expect(sheet.views).toHaveLength(1);
  });

  test('all four ledgers keep a view on every sheet', async () => {
    const week = '2026-12-14';
    const entry = { projectName: '출입 관리', now: '글', next: '', status: 'done' as const, progress: null, issue: '' };
    const workbooks = await Promise.all([
      buildDetailLedger({ week, people: [{ name: '한관리', entries: [entry] }] }),
      buildFinalLedger({
        week,
        title: '제품본부',
        kinds: [{ name: '개발', now: '금주', next: '차주' }],
        projects: [{ name: '출입 관리', people: ['한관리'], now: '금주', next: '차주', issue: '' }],
      }),
      buildAssetLedger({ department: '제품본부', teamName: '목업팀', managerName: '한관리', assets: [] }),
      buildLedger({ month: '2026-12', department: '제품본부', teamName: '목업팀', managerName: '한관리', rows: [] }),
    ]);

    const sheets = (await Promise.all(workbooks.map(open))).flatMap((workbook) => workbook.worksheets);

    expect(sheets).toHaveLength(6);
    expect(sheets.filter((sheet) => sheet.views.length !== 1).map((sheet) => sheet.name)).toEqual([]);
  });
});

describe('counting the lines of a wrapped cell', () => {
  test('each line break is a line, and an empty text is one line', () => {
    expect(wrappedLines('', { width: 20 })).toBe(1);
    expect(wrappedLines('가\n나\n\n다', { width: 20 })).toBe(4);
  });

  test('wide letters fold sooner than narrow ones', () => {
    const width = 20;

    expect(wrappedLines('가'.repeat(10), { width })).toBe(1);
    expect(wrappedLines('가'.repeat(11), { width })).toBe(2);
    expect(wrappedLines('i'.repeat(25), { width })).toBe(1);
    expect(wrappedLines('W'.repeat(11), { width })).toBe(2);
  });

  test('a word that does not fit moves to the next line whole', () => {
    // 글자를 이어 채우면 두 줄이지만, 엑셀은 낱말에서 줄을 바꿔 낱말마다 한 줄이 된다.
    const word = '가'.repeat(6);

    expect(wrappedLines(`${word} ${word} ${word}`, { width: 20 })).toBe(3);
  });

  test('a word longer than a line is cut inside', () => {
    expect(wrappedLines('https://example.com/a/very/long/path/that/never/ends', { width: 20 })).toBeGreaterThan(2);
  });

  test('larger and bold letters fold sooner', () => {
    const text = '가'.repeat(10);

    expect(wrappedLines(text, { width: 20, fontSize: 14 })).toBe(2);
    expect(wrappedLines(text, { width: 20, bold: true })).toBe(2);
  });
});

describe('the asset ledger with long text', () => {
  const asset = { category: '모니터', assetCode: 'A-1', user: '한관리', purpose: '업무', note: '', reissue: true, request: '', serial: '' };

  test('a long note wraps and raises its row, a short one keeps the template height', async () => {
    const long = '모니터 받침대가 흔들려서 교체를 요청했고 다음 달 입고 예정이라 그때까지 임시 받침대를 씁니다';
    const workbook = await open(
      await buildAssetLedger({
        department: '제품본부',
        teamName: '목업팀',
        managerName: '한관리',
        assets: [{ ...asset, note: long }, { ...asset, note: '짧은 글' }],
      }),
    );
    const sheet = workbook.getWorksheet('자산취합');

    expect(sheet?.getCell('G2').alignment?.wrapText).toBe(true);
    expect(sheet?.getRow(2).height ?? 0).toBeGreaterThan(40);
    expect(sheet?.getRow(3).height).toBe(16.5);
    expect(sheet?.getRow(1).height).toBe(16.5);
  });

  test('a row never grows past the tallest row Excel allows', async () => {
    const workbook = await open(
      await buildAssetLedger({ department: '', teamName: '팀', managerName: '한관리', assets: [{ ...asset, note: '가\n'.repeat(60) }] }),
    );

    expect(workbook.getWorksheet('자산취합')?.getRow(2).height).toBe(409);
  });
});
