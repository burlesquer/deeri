import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type ExcelJS from 'exceljs';
import type { AssetLedgerDto, SessionResult } from '@deeri/shared';
import {
  assetLedgerFileName,
  buildAssetLedger,
  departmentLabel,
} from '../src/features/assets/ledger.js';
import {
  addItem,
  addReissue,
  confirm,
  createAssetTeam,
  sendCollection,
  SUBMIT_WINDOW,
  teamView,
  type AssetTeam,
} from './helpers/assets.js';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  DEPARTMENT,
  errorCodeOf,
  readWorkbook,
  signupAndJoin,
  signupPersonal,
  teamInvariantViolations,
} from './helpers/testApp.js';

const CODE_NOTE = '※자산코드는 자산물품 뒷면 부착스티커 바코드 번호를 의미함';
const SERIAL_NOTE = '자산코드 미부착건은 시리얼 번호 같이 전달 요청 드립니다.';
const HEADER_FILL = 'FFE2EFD9';

/** 한 줄을 A열부터 width칸까지 글자로 읽는다. 빈 칸은 '' */
const rowTexts = (sheet: ExcelJS.Worksheet, row: number, width: number): string[] =>
  Array.from({ length: width }, (_, index) => sheet.getRow(row).getCell(index + 1).text);
const fillOf = (cell: ExcelJS.Cell): string | undefined =>
  cell.fill?.type === 'pattern' ? cell.fill.fgColor?.argb : undefined;
const widthsOf = (sheet: ExcelJS.Worksheet, count: number): number[] =>
  Array.from({ length: count }, (_, index) => Number((sheet.getColumn(index + 1).width ?? 0).toFixed(1)));

describe('asset ledger workbook', () => {
  const NO_REISSUE = { reissue: false, request: '', serial: '' };
  const input = {
    department: '텝섹',
    teamName: '제1 보안연구소',
    managerName: '바기',
    assets: [
      { category: '노트북', assetCode: 'WNB1000271', user: '박성준', purpose: '사무용', note: '', ...NO_REISSUE },
      {
        category: '모니터',
        assetCode: '',
        user: '김민혁',
        purpose: '사무용',
        note: '스티커 없음',
        reissue: true,
        request: '스티커 훼손',
        serial: 'SN-77',
      },
      { category: 'GPU 서버', assetCode: 'SRV-9', user: '공용', purpose: '사무용', note: '서버실', ...NO_REISSUE },
    ],
  };

  test('has the two template sheets with the same headers, fill, notes and column widths', async () => {
    const workbook = await readWorkbook(await buildAssetLedger(input));

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['자산취합', '자산코드 재발급필요']);
    const [assets, reissues] = workbook.worksheets as [ExcelJS.Worksheet, ExcelJS.Worksheet];

    expect(rowTexts(assets, 1, 8)).toEqual(['구분', '자산코드', '부서', '사용자', '담당자', '용도', '비고', CODE_NOTE]);
    for (let column = 1; column <= 7; column += 1) {
      const cell = assets.getRow(1).getCell(column);
      expect([column, fillOf(cell)]).toEqual([column, HEADER_FILL]);
      expect(cell.alignment).toMatchObject({ horizontal: 'center', vertical: 'middle' });
      expect(cell.border?.bottom?.style).toBe('thin');
      expect(cell.font?.bold ?? false).toBe(false);
    }
    expect(fillOf(assets.getCell('H1'))).toBeUndefined();
    expect(widthsOf(assets, 8)).toEqual([12.4, 14.7, 20.4, 12.4, 12.4, 15.7, 32.0, 8.7]);

    expect(rowTexts(reissues, 1, 7)).toEqual(['구분', '자산코드', '부서', '사용자', '재발급 요청', '시리얼번호', CODE_NOTE]);
    for (let column = 1; column <= 6; column += 1) {
      expect([column, fillOf(reissues.getRow(1).getCell(column))]).toEqual([column, HEADER_FILL]);
    }
    expect(fillOf(reissues.getCell('G1'))).toBeUndefined();
    expect(reissues.getCell('G2').text).toBe(SERIAL_NOTE);
    expect(reissues.getCell('G2').isMerged).toBe(true);
    expect(reissues.getCell('L2').master.address).toBe('G2');
    expect(reissues.getCell('M2').isMerged).toBe(false);
    expect(widthsOf(reissues, 7)).toEqual([12.3, 14.7, 22.0, 12.9, 21.3, 25.4, 8.7]);
  });

  test('sheet 1 lists every asset, sheet 2 only those marked for reissue; the department is "부서명 팀명"', async () => {
    const workbook = await readWorkbook(await buildAssetLedger(input));
    const [assets, reissues] = workbook.worksheets as [ExcelJS.Worksheet, ExcelJS.Worksheet];

    expect(rowTexts(assets, 2, 7)).toEqual(['노트북', 'WNB1000271', '텝섹 제1 보안연구소', '박성준', '바기', '사무용', '']);
    // 재발급이 필요한 자산도 시트 1에 들어간다. 자산코드가 없으면 빈 칸이다.
    expect(rowTexts(assets, 3, 7)).toEqual(['모니터', '', '텝섹 제1 보안연구소', '김민혁', '바기', '사무용', '스티커 없음']);
    expect(assets.getCell('B3').value).toBeNull();
    expect(assets.getCell('B3').border?.left?.style).toBe('thin');
    expect(rowTexts(assets, 4, 7)).toEqual(['GPU 서버', 'SRV-9', '텝섹 제1 보안연구소', '공용', '바기', '사무용', '서버실']);
    expect(rowTexts(assets, 5, 7).join('')).toBe('');
    expect(assets.getCell('G2').value).toBeNull();
    expect(fillOf(assets.getCell('A2'))).toBeUndefined();
    expect(assets.getCell('A2').border?.left?.style).toBe('thin');

    // 재발급 첫 줄은 안내 문구(G2)와 같은 행에 놓인다.
    expect(rowTexts(reissues, 2, 7)).toEqual(['모니터', '', '텝섹 제1 보안연구소', '김민혁', '스티커 훼손', 'SN-77', SERIAL_NOTE]);
    expect(rowTexts(reissues, 3, 6).join('')).toBe('');
  });

  test('with nothing written both sheets still carry headers and notes', async () => {
    const workbook = await readWorkbook(await buildAssetLedger({ ...input, assets: [] }));
    const [assets, reissues] = workbook.worksheets as [ExcelJS.Worksheet, ExcelJS.Worksheet];

    expect(assets.getCell('H1').text).toBe(CODE_NOTE);
    expect(rowTexts(assets, 2, 7).join('')).toBe('');
    expect(reissues.getCell('G1').text).toBe(CODE_NOTE);
    expect(reissues.getCell('G2').text).toBe(SERIAL_NOTE);
  });

  test('file name and department label drop an empty department', () => {
    expect(assetLedgerFileName('텝섹', '제1 보안연구소')).toBe('텝섹_제1 보안연구소_자산 취합 관리대장.xlsx');
    expect(assetLedgerFileName('', '픽셀팀')).toBe('픽셀팀_자산 취합 관리대장.xlsx');
    expect(assetLedgerFileName('R&D/1', 'a:b')).toBe('R&D_1_a_b_자산 취합 관리대장.xlsx');
    expect(departmentLabel('텝섹', '제1 보안연구소')).toBe('텝섹 제1 보안연구소');
    expect(departmentLabel('', '픽셀팀')).toBe('픽셀팀');
  });
});

describe('GET /assets/admin/ledger', () => {
  let team: AssetTeam;
  let third: SessionResult;
  beforeEach(async () => {
    team = await createAssetTeam();
    // 실명이 없는 팀원은 닉네임으로 찍힌다.
    third = await signupPersonal(team.ctx, 'U0000CCCC', 'member_2', '별명만');
    team.ctx.db.prepare('UPDATE users SET name = NULL WHERE id = ?').run(third.user.id);
    dataOf(await call(team.ctx, 'POST', '/teams/join', { token: third.token, body: { teamId: team.teamId } }));
    dataOf(
      await call(team.ctx, 'POST', '/teams/mine/requests/approve', {
        token: team.manager.token,
        body: { userId: third.user.id },
      }),
    );
  });
  afterEach(async () => {
    expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
    await team.ctx.app.close();
  });

  const mgr = () => team.manager.token;
  const mem = () => team.member.token;
  const ledger = (token = mgr()) => call<AssetLedgerDto>(team.ctx, 'GET', '/assets/admin/ledger', { token });
  const sheets = async (dto: AssetLedgerDto) => {
    const workbook = await readWorkbook(Buffer.from(dto.base64, 'base64'));
    return workbook.worksheets as [ExcelJS.Worksheet, ExcelJS.Worksheet];
  };
  const dataRows = (sheet: ExcelJS.Worksheet, width: number): string[][] => {
    const rows: string[][] = [];
    for (let row = 2; rowTexts(sheet, row, width).join('') !== ''; row += 1) rows.push(rowTexts(sheet, row, width));
    return rows;
  };

  test('lists members in join order then shared, with real names and the asset manager as 담당자', async () => {
    dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', category: '서버', assetCode: 'S-1', note: '서버실' }));
    dataOf(await addItem(team.ctx, third.token, { assetCode: 'C-1' }));
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'B-1' }));
    dataOf(await addItem(team.ctx, mem(), { category: '모니터', assetCode: 'B-2' }));
    dataOf(await addItem(team.ctx, mgr(), { assetCode: 'A-1' }));
    dataOf(await addReissue(team.ctx, mgr(), { scope: 'shared', serial: 'S-R' }));
    dataOf(await addReissue(team.ctx, mem(), { assetCode: 'OLD-1', serial: 'B-R', note: '교체 예정' }));

    const res = await ledger();

    expect(res.status).toBe(200);
    const dto = dataOf(res);
    expect(dto.fileName).toBe(`${DEPARTMENT}_픽셀팀_자산 취합 관리대장.xlsx`);
    const [assets, reissues] = await sheets(dto);
    const department = `${DEPARTMENT} 픽셀팀`;
    const managerName = team.manager.user.name ?? '';
    const memberName = team.member.user.name ?? '';
    expect(dataRows(assets, 7)).toEqual([
      ['노트북', 'A-1', department, managerName, managerName, '사무용', ''],
      ['노트북', 'B-1', department, memberName, managerName, '사무용', ''],
      ['모니터', 'B-2', department, memberName, managerName, '사무용', ''],
      ['모니터', 'OLD-1', department, memberName, managerName, '사무용', '교체 예정'],
      ['노트북', 'C-1', department, '별명만', managerName, '사무용', ''],
      ['서버', 'S-1', department, '공용', managerName, '사무용', '서버실'],
      ['모니터', '', department, '공용', managerName, '사무용', ''],
    ]);
    expect(dataRows(reissues, 6)).toEqual([
      ['모니터', 'OLD-1', department, memberName, '스티커 훼손', 'B-R'],
      ['모니터', '', department, '공용', '스티커 훼손', 'S-R'],
    ]);
    expect((await teamView(team.ctx, mgr())).counts).toEqual({ assets: 7, reissues: 2 });
  });

  test('담당자 follows the role, and a team without a department uses the team name alone', async () => {
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'B-1' }));
    // 부서명이 생기기 전에 만들어진 팀은 부서명이 비어 있다.
    team.ctx.db.prepare(`UPDATE teams SET department = '' WHERE id = ?`).run(team.teamId);
    dataOf(await call(team.ctx, 'POST', '/teams/mine/asset-manager', { token: mgr(), body: { userId: third.user.id } }));

    expect(errorCodeOf(await ledger(mgr()))).toBe('FORBIDDEN');
    const dto = dataOf(await ledger(third.token));

    expect(dto.fileName).toBe('픽셀팀_자산 취합 관리대장.xlsx');
    const [assets] = await sheets(dto);
    expect(dataRows(assets, 7)).toEqual([['노트북', 'B-1', '픽셀팀', team.member.user.name, '별명만', '사무용', '']]);
  });

  test('is refused while someone is still pending, and opens when everyone confirmed', async () => {
    dataOf(await sendCollection(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mem()));

    const blocked = await ledger();
    expect(blocked.status).toBe(409);
    expect(errorCodeOf(blocked)).toBe('ASSET_LEDGER_NOT_READY');

    dataOf(await confirm(team.ctx, third.token));
    expect((await ledger()).status).toBe(200);
  });

  test('is refused again when a confirmed member edits while the collection is active', async () => {
    dataOf(await sendCollection(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mem()));
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'B-9' }));
    dataOf(await confirm(team.ctx, third.token));

    expect(errorCodeOf(await ledger())).toBe('ASSET_LEDGER_NOT_READY');
    dataOf(await confirm(team.ctx, mem()));
    expect((await ledger()).status).toBe(200);
  });

  test('another team\'s assets never appear', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    dataOf(await addItem(team.ctx, other.admin.token, { assetCode: 'X-1' }));
    dataOf(await addReissue(team.ctx, other.admin.token, { scope: 'shared', serial: 'X-R' }));
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'B-1' }));

    const [assets, reissues] = await sheets(dataOf(await ledger()));

    expect(dataRows(assets, 7).map((row) => row[1])).toEqual(['B-1']);
    expect(dataRows(reissues, 6)).toEqual([]);
  });

  test('opens by the clock alone once the deadline passes', async () => {
    dataOf(await sendCollection(team.ctx, mgr()));
    team.ctx.clock.advance(SUBMIT_WINDOW - 1);
    expect(errorCodeOf(await ledger())).toBe('ASSET_LEDGER_NOT_READY');

    team.ctx.clock.advance(1);

    expect((await ledger()).status).toBe(200);
  });

  test('a late joiner is in the ledger even though they are not a collection target', async () => {
    dataOf(await sendCollection(team.ctx, mgr()));
    for (const token of [mgr(), mem(), third.token]) dataOf(await confirm(team.ctx, token));
    const late = await signupAndJoin(team.ctx, 'U0000DDDD', 'late_one', team.code, mgr());
    dataOf(await addItem(team.ctx, late.token, { assetCode: 'L-1' }));

    const [assets] = await sheets(dataOf(await ledger()));

    expect(dataRows(assets, 7).map((row) => row[1])).toEqual(['L-1']);
  });
});
