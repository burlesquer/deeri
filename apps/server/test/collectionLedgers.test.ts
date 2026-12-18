import ExcelJS from 'exceljs';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type {
  AssetCollectionDetailDto,
  AssetCollectionMemberDto,
  CollectionDetailDto,
  CollectionLedgerDto,
  CollectionListDto,
  WeeklyReportCollectionMemberDto,
  WelfareCollectionMemberDto,
} from '@deeri/shared';
import { addItem, confirm, createAssetTeam, sendCollection, SUBMIT_WINDOW, type AssetTeam } from './helpers/assets.js';
import { call, createTeamWithAdmin, dataOf, errorCodeOf, signupAndJoin, solidPng, type TestContext } from './helpers/testApp.js';
import {
  addEntry,
  compile,
  compileAll,
  createWeeklyTeam,
  goTo,
  putCompile,
  sign,
  requestCollection as requestWeekly,
  THIS_WEEK,
  type WeeklyTeam,
} from './helpers/weeklyReport.js';
import {
  cardNumberOf,
  countRows,
  createWelfareTeam,
  HOUR,
  kst,
  requestCollection as requestWelfare,
  uploadCapture,
  type WelfareTeam,
} from './helpers/welfare.js';

type Feature = 'assets' | 'welfare' | 'weekly-report';

const MISSING = 'COLLECTION_LEDGER_MISSING';
const base = (feature: Feature) => `/${feature}/admin/collections`;
/** 최근 것부터 */
const idsOf = async (ctx: TestContext, token: string, feature: Feature): Promise<string[]> =>
  dataOf(await call<CollectionListDto>(ctx, 'GET', base(feature), { token })).collections.map(({ id }) => id);
const ledgerOf = (ctx: TestContext, token: string, feature: Feature, id: string, kind = 'main') =>
  call<CollectionLedgerDto>(ctx, 'GET', `${base(feature)}/${id}/ledger/${kind}`, { token });
const ledgersOf = async (ctx: TestContext, token: string, feature: Feature, id: string) =>
  dataOf(
    await call<CollectionDetailDto | AssetCollectionDetailDto>(ctx, 'GET', `${base(feature)}/${id}`, { token }),
  ).ledgers;

/** 엑셀의 모든 칸을 한 줄로 이어 붙인 글 */
async function textOf({ base64 }: CollectionLedgerDto): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(base64, 'base64') as unknown as ArrayBuffer);
  return workbook.worksheets.map((sheet) => JSON.stringify(sheet.getSheetValues())).join('\n');
}

describe('the excel of a past asset collection', () => {
  let team: AssetTeam;
  beforeEach(async () => {
    team = await createAssetTeam();
    dataOf(await addItem(team.ctx, team.member.token, { assetCode: 'WNB1000001' }));
  });
  afterEach(() => team.ctx.app.close());

  const collect = async () => {
    dataOf(await sendCollection(team.ctx, team.manager.token));
    return (await idsOf(team.ctx, team.manager.token, 'assets'))[0] ?? '';
  };
  const add = async (assetCode: string) => dataOf(await addItem(team.ctx, team.member.token, { assetCode }));
  const saved = async (id: string) => textOf(dataOf(await ledgerOf(team.ctx, team.manager.token, 'assets', id)));

  test('keeps the list as it was at the deadline, whatever is added later or collected again', async () => {
    const id = await collect();
    await add('WNB1000002');
    team.ctx.clock.advance(SUBMIT_WINDOW);
    await add('WNB1000003');
    const next = await collect();

    expect(next).not.toBe(id);
    const text = await saved(id);
    expect(text).toContain('WNB1000001');
    expect(text).toContain('WNB1000002');
    expect(text).not.toContain('WNB1000003');
    expect(await ledgersOf(team.ctx, team.manager.token, 'assets', id)).toEqual(['main']);
  });

  test('cannot be downloaded while the collection is running, nor after it was recalled', async () => {
    const id = await collect();
    expect(await ledgersOf(team.ctx, team.manager.token, 'assets', id)).toEqual([]);
    const running = await ledgerOf(team.ctx, team.manager.token, 'assets', id);
    expect([running.status, errorCodeOf(running)]).toEqual([404, MISSING]);

    dataOf(await call(team.ctx, 'POST', `${base('assets')}/${id}/recall`, { token: team.manager.token }));
    team.ctx.clock.advance(SUBMIT_WINDOW);
    await add('WNB1000002');
    expect(errorCodeOf(await ledgerOf(team.ctx, team.manager.token, 'assets', id))).toBe(MISSING);
  });

  test('asking again in the same collection drops what was kept, and keeps the new content when it ends again', async () => {
    const id = await collect();
    dataOf(await confirm(team.ctx, team.manager.token));
    dataOf(await confirm(team.ctx, team.member.token));
    expect(await saved(id)).toContain('WNB1000001');

    expect(await collect()).toBe(id);
    await add('WNB1000002');
    expect(await ledgersOf(team.ctx, team.manager.token, 'assets', id)).toEqual([]);

    team.ctx.clock.advance(SUBMIT_WINDOW);
    await add('WNB1000003');
    const text = await saved(id);
    expect(text).toContain('WNB1000002');
    expect(text).not.toContain('WNB1000003');
  });

  test('shows the list of someone signed automatically, as it was at the deadline', async () => {
    const id = await collect();
    team.ctx.clock.advance(SUBMIT_WINDOW);
    await add('WNB1000003');
    const person = dataOf(
      await call<AssetCollectionMemberDto>(team.ctx, 'GET', `${base('assets')}/${id}/members/${team.member.user.id}`, {
        token: team.manager.token,
      }),
    );
    expect(person).toMatchObject({ member: { status: 'deemed' }, signature: null });
    expect(person.deemedAssets?.map(({ assetCode }) => assetCode)).toEqual(['WNB1000001']);
  });

  test('is only for the asset manager of that team, and only of kind main', async () => {
    const id = await collect();
    team.ctx.clock.advance(SUBMIT_WINDOW);
    const { admin: outsider } = await createTeamWithAdmin(team.ctx, 'U0000CCCC', 'manager_2', '다른팀');

    expect((await ledgerOf(team.ctx, team.member.token, 'assets', id)).status).toBe(403);
    expect(errorCodeOf(await ledgerOf(team.ctx, outsider.token, 'assets', id))).toBe('COLLECTION_NOT_FOUND');
    expect(errorCodeOf(await ledgerOf(team.ctx, team.manager.token, 'assets', id, 'final'))).toBe(MISSING);
    expect((await ledgerOf(team.ctx, team.manager.token, 'assets', id, 'other')).status).toBe(400);
    expect((await ledgerOf(team.ctx, team.manager.token, 'assets', id)).status).toBe(200);
  });

  test('what was kept is unreadable in the database, and missing when it cannot be decrypted', async () => {
    const id = await collect();
    team.ctx.clock.advance(SUBMIT_WINDOW);
    await saved(id);
    const { content } = team.ctx.db.prepare('SELECT content FROM collection_ledgers').get() as { content: string };
    expect(content).not.toContain('WNB1000001');

    team.ctx.db.prepare(`UPDATE collection_ledgers SET content = 'broken'`).run();
    expect(errorCodeOf(await ledgerOf(team.ctx, team.manager.token, 'assets', id))).toBe(MISSING);
  });
});

describe('the excel of a past welfare collection', () => {
  const MONTH = '2026-05';
  let team: WelfareTeam;
  let id: string;
  beforeEach(async () => {
    team = await createWelfareTeam(kst(2026, 6, 2, 10, 0));
    for (const { token } of [team.manager, team.member]) dataOf(await uploadCapture(team.ctx, token, MONTH, solidPng()));
    dataOf(await requestWelfare(team.ctx, team.manager.token, MONTH));
    id = (await idsOf(team.ctx, team.manager.token, 'welfare'))[0] ?? '';
  });
  afterEach(() => team.ctx.app.close());

  const saved = async () => textOf(dataOf(await ledgerOf(team.ctx, team.manager.token, 'welfare', id)));

  test('keeps the credit of that time when it is changed later', async () => {
    team.ctx.clock.advance(61 * HOUR);
    const before = await saved();
    dataOf(await call(team.ctx, 'PUT', '/welfare/admin/credit', { token: team.manager.token, body: { monthlyCredit: 123_000 } }));

    expect(before).toContain('9420-1234-5678-5678');
    expect(await saved()).toBe(before);
    expect(await ledgersOf(team.ctx, team.manager.token, 'welfare', id)).toEqual(['main']);
  });

  test('shows the capture of someone signed automatically, without a signature', async () => {
    const path = `${base('welfare')}/${id}/members/${team.member.user.id}`;
    const person = async () =>
      dataOf(await call<WelfareCollectionMemberDto>(team.ctx, 'GET', path, { token: team.manager.token }));
    expect((await person()).capture).toBeNull();

    team.ctx.clock.advance(61 * HOUR);
    expect(await person()).toMatchObject({ member: { status: 'deemed' }, capture: { mime: 'image/png', strokes: null } });
  });

  test('loses the full number of the previous card when someone verifies another one', async () => {
    team.ctx.clock.advance(61 * HOUR);
    expect(await saved()).toContain('9420-1234-5678-5678');
    const body = { cardLoginIdMasked: 'wo*******', cardNumber: cardNumberOf('9999') };
    dataOf(await call(team.ctx, 'POST', '/welfare/account/verified', { token: team.member.token, body }));

    const text = await saved();
    expect(text).not.toContain('9420-1234-5678-5678');
    expect(text).toContain('Name member');
  });

  test('loses the full card number of someone who leaves, but keeps their row', async () => {
    team.ctx.clock.advance(61 * HOUR);
    await saved();
    dataOf(await call(team.ctx, 'POST', '/teams/mine/leave', { token: team.member.token }));

    const text = await saved();
    expect(text).not.toContain('9420-1234-5678-5678');
    expect(text).toContain('Name member');
    expect(text).toContain('9420-1234-5678-1234');
  });

  test('goes away with the team', async () => {
    team.ctx.clock.advance(61 * HOUR);
    await saved();
    expect(countRows(team.ctx, 'collection_ledgers')).toBe(1);
    team.ctx.db.prepare('DELETE FROM collections').run();
    expect(countRows(team.ctx, 'collection_ledgers')).toBe(0);
  });
});

describe('the excels of a past weekly report collection', () => {
  /** 금요일 기한이 지난 뒤, 같은 주의 일요일 */
  const SUNDAY = kst(2026, 12, 20, 10, 0);
  let team: WeeklyTeam;
  let id: string;
  beforeEach(async () => {
    team = await createWeeklyTeam();
    dataOf(await addEntry(team.ctx, team.member.token, { projectName: '처음 일' }));
    dataOf(await requestWeekly(team.ctx, team.manager.token));
    id = (await idsOf(team.ctx, team.manager.token, 'weekly-report'))[0] ?? '';
  });
  afterEach(() => team.ctx.app.close());

  const ledger = (kind: string, of = id) => ledgerOf(team.ctx, team.manager.token, 'weekly-report', of, kind);
  const kinds = (of = id) => ledgersOf(team.ctx, team.manager.token, 'weekly-report', of);

  test('per person: the work at the deadline; final: only after it is written up', async () => {
    expect(await kinds()).toEqual([]);
    goTo(team.ctx, SUNDAY);
    expect(await kinds()).toEqual(['main']);
    expect(errorCodeOf(await ledger('final'))).toBe(MISSING);

    await compileAll(team.ctx, team.manager.token);
    expect(await kinds()).toEqual(['main', 'final']);
    expect(await textOf(dataOf(await ledger('main')))).toContain('처음 일');
    expect(await textOf(dataOf(await ledger('final')))).toContain('요약 금주');
  });

  test('work added by someone who joined after everyone signed does not touch what was kept', async () => {
    dataOf(await addEntry(team.ctx, team.manager.token, { projectName: '관리자 일' }));
    dataOf(await sign(team.ctx, team.manager.token));
    dataOf(await sign(team.ctx, team.member.token));
    expect(await kinds()).toEqual(['main']);
    const late = await signupAndJoin(team.ctx, 'U0000CCCC', 'member_2', team.code, team.manager.token);
    dataOf(await addEntry(team.ctx, late.token, { projectName: '늦은 일' }));

    expect(await kinds()).toEqual(['main']);
    expect(await textOf(dataOf(await ledger('main')))).not.toContain('늦은 일');
  });

  test('a new collection of the same week leaves both excels of the former one as they were', async () => {
    goTo(team.ctx, SUNDAY);
    await compileAll(team.ctx, team.manager.token);
    const before = await textOf(dataOf(await ledger('final')));
    dataOf(
      await requestWeekly(team.ctx, team.manager.token, { deadline: new Date(SUNDAY + 5 * HOUR).toISOString() }),
    );
    const next = (await idsOf(team.ctx, team.manager.token, 'weekly-report'))[0] ?? '';
    expect(next).not.toBe(id);
    dataOf(await addEntry(team.ctx, team.member.token, { projectName: '나중 일' }));
    goTo(team.ctx, SUNDAY + 6 * HOUR);
    await compileAll(team.ctx, team.manager.token);
    const { summaries } = await compile(team.ctx, team.manager.token);
    const summary = summaries.find(({ projectKeys }) => projectKeys.length > 0);
    dataOf(
      await putCompile(team.ctx, team.manager.token, 'summary', {
        week: THIS_WEEK,
        kindId: summary?.kindId,
        now: '고쳐 쓴 요약',
        next: '',
        source: summary?.source,
        done: true,
      }),
    );

    const path = `${base('weekly-report')}/${id}/members/${team.member.user.id}`;
    const person = dataOf(await call<WeeklyReportCollectionMemberDto>(team.ctx, 'GET', path, { token: team.manager.token }));
    expect(person).toMatchObject({ member: { status: 'deemed' }, strokes: null });
    expect(person.entries.map(({ projectName }) => projectName)).toEqual(['처음 일']);

    expect(await kinds()).toEqual(['main', 'final']);
    expect(await textOf(dataOf(await ledger('final')))).toBe(before);
    expect(await textOf(dataOf(await ledger('main')))).not.toContain('나중 일');
    expect(await textOf(dataOf(await ledger('final', next)))).toContain('고쳐 쓴 요약');
    expect(await textOf(dataOf(await ledger('main', next)))).toContain('나중 일');
  });
});
