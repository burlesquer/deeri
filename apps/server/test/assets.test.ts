import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  ASSET_DEFAULT_CATEGORIES,
  ASSET_DEFAULT_PURPOSES,
  ASSET_LIMITS,
  type AssetListDto,
  type AssetOptionsDto,
  type SessionResult,
} from '@deeri/shared';
import {
  addItem,
  addReissue,
  confirm,
  createAssetTeam,
  itemBody,
  reissueBody,
  sendCollection,
  type AssetTeam,
} from './helpers/assets.js';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  errorCodeOf,
  signupAndJoin,
  signupPersonal,
  teamInvariantViolations,
} from './helpers/testApp.js';

let team: AssetTeam;
beforeEach(async () => {
  team = await createAssetTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const mgr = () => team.manager.token;
const mem = () => team.member.token;
const get = <T>(url: string, token: string) => call<T>(team.ctx, 'GET', url, { token });
const list = async (url: string, token: string) => dataOf(await get<AssetListDto>(url, token));
const codesOf = (dto: AssetListDto) => dto.assets.map((asset) => asset.assetCode);

describe('asset options', () => {
  const options = (token: string) => get<AssetOptionsDto>('/assets/options', token);
  const put = (token: string, body: unknown) =>
    call<AssetOptionsDto>(team.ctx, 'PUT', '/assets/options', { token, body });

  test('a team with no stored options gets the defaults, and members can read them', async () => {
    const expected = { categories: [...ASSET_DEFAULT_CATEGORIES], purposes: [...ASSET_DEFAULT_PURPOSES] };

    expect(dataOf(await options(mgr()))).toEqual(expected);
    expect(dataOf(await options(mem()))).toEqual(expected);
  });

  test('the asset manager replaces both lists in the order sent; values already written stay', async () => {
    dataOf(await addItem(team.ctx, mem(), { category: '노트북' }));

    const res = await put(mgr(), { categories: ['태블릿', '모니터'], purposes: ['개발용', '사무용'] });

    expect(dataOf(res)).toEqual({ categories: ['태블릿', '모니터'], purposes: ['개발용', '사무용'] });
    expect(dataOf(await options(mem()))).toEqual({ categories: ['태블릿', '모니터'], purposes: ['개발용', '사무용'] });
    expect((await list('/assets/mine', mem())).assets[0]?.category).toBe('노트북');
  });

  test('only the asset manager may change them, and the lists are validated', async () => {
    const valid = { categories: ['태블릿'], purposes: ['개발용'] };

    expect(errorCodeOf(await put(mem(), valid))).toBe('FORBIDDEN');
    expect(errorCodeOf(await put(mgr(), { categories: [], purposes: ['개발용'] }))).toBe('VALIDATION');
    expect(errorCodeOf(await put(mgr(), { categories: ['a', 'a'], purposes: ['개발용'] }))).toBe('VALIDATION');
    expect(errorCodeOf(await put(mgr(), { categories: ['x'.repeat(21)], purposes: ['개발용'] }))).toBe('VALIDATION');
    expect(dataOf(await options(mgr())).categories).toEqual([...ASSET_DEFAULT_CATEGORIES]);
  });

  test('options belong to one team', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    dataOf(await put(mgr(), { categories: ['태블릿'], purposes: ['개발용'] }));

    expect(dataOf(await options(other.admin.token)).categories).toEqual([...ASSET_DEFAULT_CATEGORIES]);
  });
});

describe('my assets', () => {
  test('a member writes, edits and deletes their own assets; each write returns the updated list', async () => {
    const created = dataOf(await addItem(team.ctx, mem(), { note: ' 창가 자리 ' }));
    expect(created).toEqual({
      assets: [
        {
          id: expect.any(String),
          ownerId: team.member.user.id,
          ownerLabel: `member_1 (${team.member.user.name})`,
          category: '노트북',
          assetCode: 'WNB1000271',
          purpose: '사무용',
          note: '창가 자리',
          reissue: false,
          serial: '',
          request: '',
        },
      ],
    });
    const id = created.assets[0]?.id ?? '';
    dataOf(await addItem(team.ctx, mem(), { category: '모니터', assetCode: 'WMN0000196' }));

    const updated = dataOf(
      await call<AssetListDto>(team.ctx, 'PUT', `/assets/items/${id}`, {
        token: mem(),
        body: itemBody({ assetCode: 'WNB9999999' }),
      }),
    );
    expect(codesOf(updated)).toEqual(['WNB9999999', 'WMN0000196']);

    const removed = dataOf(await call<AssetListDto>(team.ctx, 'DELETE', `/assets/items/${id}`, { token: mem() }));
    expect(codesOf(removed)).toEqual(['WMN0000196']);
    expect(codesOf(await list('/assets/mine', mem()))).toEqual(['WMN0000196']);
  });

  test('an asset marked for reissue may leave the code empty and carries a serial and a request', async () => {
    const created = dataOf(await addReissue(team.ctx, mem(), { serial: ' SN-001 ' }));

    expect(created.assets[0]).toMatchObject({
      category: '모니터',
      assetCode: '',
      purpose: '사무용',
      reissue: true,
      serial: 'SN-001',
      request: '스티커 훼손',
    });
    const withCode = dataOf(await addReissue(team.ctx, mem(), { assetCode: 'OLD-1' }));
    expect(withCode.assets[1]).toMatchObject({ assetCode: 'OLD-1', reissue: true });
  });

  test('without the reissue mark the code is required and serial and request are stored empty', async () => {
    expect(errorCodeOf(await addItem(team.ctx, mem(), { assetCode: ' ' }))).toBe('VALIDATION');
    expect(errorCodeOf(await addItem(team.ctx, mem(), { assetCode: undefined }))).toBe('VALIDATION');

    const created = dataOf(await addItem(team.ctx, mem(), { serial: 'SN-9', request: '바꿔 주세요' }));
    expect(created.assets[0]).toMatchObject({ reissue: false, serial: '', request: '' });

    // 재발급 표시를 끄면 적어 둔 시리얼번호와 요청도 지워진다.
    const id = dataOf(await addReissue(team.ctx, mem())).assets[1]?.id ?? '';
    const cleared = dataOf(
      await call<AssetListDto>(team.ctx, 'PUT', `/assets/items/${id}`, {
        token: mem(),
        body: reissueBody({ reissue: false, assetCode: 'NEW-1' }),
      }),
    );
    expect(cleared.assets[1]).toMatchObject({ assetCode: 'NEW-1', reissue: false, serial: '', request: '' });
    expect(
      errorCodeOf(
        await call(team.ctx, 'PUT', `/assets/items/${id}`, { token: mem(), body: reissueBody({ reissue: false }) }),
      ),
    ).toBe('VALIDATION');
  });

  test('category and purpose must be on the team lists; lengths are limited', async () => {
    expect(errorCodeOf(await addItem(team.ctx, mem(), { category: '의자' }))).toBe('VALIDATION');
    expect(errorCodeOf(await addItem(team.ctx, mem(), { purpose: '게임용' }))).toBe('VALIDATION');
    expect(errorCodeOf(await addReissue(team.ctx, mem(), { category: '의자' }))).toBe('VALIDATION');
    expect(errorCodeOf(await addItem(team.ctx, mem(), { scope: 'everyone' }))).toBe('VALIDATION');
    expect(errorCodeOf(await addReissue(team.ctx, mem(), { serial: 'x'.repeat(ASSET_LIMITS.serialMax + 1) }))).toBe(
      'VALIDATION',
    );
    expect(
      errorCodeOf(await addReissue(team.ctx, mem(), { request: 'x'.repeat(ASSET_LIMITS.reissueRequestMax + 1) })),
    ).toBe('VALIDATION');

    dataOf(
      await call(team.ctx, 'PUT', '/assets/options', {
        token: mgr(),
        body: { categories: ['의자'], purposes: ['게임용'] },
      }),
    );
    expect((await addItem(team.ctx, mem(), { category: '의자', purpose: '게임용' })).status).toBe(200);
    expect(errorCodeOf(await addItem(team.ctx, mem()))).toBe('VALIDATION');
  });

  test('one owner can hold at most the limit', async () => {
    const insert = team.ctx.db.prepare(
      `INSERT INTO asset_items (id, team_id, owner_user_id, category, asset_code, purpose, note, created_at)
       VALUES (?, ?, ?, '노트북', 'X', '사무용', '', 1)`,
    );
    for (let index = 0; index < ASSET_LIMITS.itemsPerOwnerMax; index += 1) {
      insert.run(`bulk-${index}`, team.teamId, team.member.user.id);
    }

    expect(errorCodeOf(await addItem(team.ctx, mem()))).toBe('VALIDATION');
    expect((await addItem(team.ctx, mgr())).status).toBe(200);
    // 공용은 자산 관리자의 것과 따로 센다.
    expect((await addItem(team.ctx, mgr(), { scope: 'shared' })).status).toBe(200);
  });

  test('nobody can touch another member\'s asset, not even the asset manager', async () => {
    const id = dataOf(await addItem(team.ctx, mem())).assets[0]?.id ?? '';

    for (const scope of ['mine', 'shared']) {
      const res = await call(team.ctx, 'PUT', `/assets/items/${id}`, { token: mgr(), body: itemBody({ scope }) });
      expect(errorCodeOf(res)).toBe('ASSET_NOT_FOUND');
    }
    expect(errorCodeOf(await call(team.ctx, 'DELETE', `/assets/items/${id}`, { token: mgr() }))).toBe('ASSET_NOT_FOUND');
    expect(errorCodeOf(await call(team.ctx, 'DELETE', '/assets/items/no-such-id', { token: mem() }))).toBe(
      'ASSET_NOT_FOUND',
    );
    expect(codesOf(await list('/assets/mine', mem()))).toEqual(['WNB1000271']);
    expect(codesOf(await list('/assets/mine', mgr()))).toEqual([]);
  });

  test('there is no lock: a confirmed or deemed member can still write', async () => {
    const id = dataOf(await addItem(team.ctx, mem())).assets[0]?.id ?? '';
    dataOf(await sendCollection(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mem()));

    expect((await addItem(team.ctx, mem(), { assetCode: 'B-2' })).status).toBe(200);
    team.ctx.clock.advance(ASSET_LIMITS.submitWindowHours * 60 * 60 * 1000);
    expect(
      (await call(team.ctx, 'PUT', `/assets/items/${id}`, { token: mem(), body: itemBody({ note: '고침' }) })).status,
    ).toBe(200);
    expect((await call(team.ctx, 'DELETE', `/assets/items/${id}`, { token: mem() })).status).toBe(200);
    expect((await addItem(team.ctx, mgr())).status).toBe(200);
  });

  test('needs a session and a team', async () => {
    const outsider = await signupPersonal(team.ctx, 'U0000DDDD', 'outsider_1');

    expect((await call(team.ctx, 'GET', '/assets/mine')).status).toBe(401);
    for (const url of ['/assets/mine', '/assets/options', '/assets/overview', '/assets/admin/team']) {
      expect(errorCodeOf(await get(url, outsider.token))).toBe('NOT_IN_TEAM');
    }
    expect(errorCodeOf(await addItem(team.ctx, outsider.token))).toBe('NOT_IN_TEAM');
  });

  test('the old separate endpoints are gone', async () => {
    for (const url of ['/assets/shared', '/assets/team', '/assets/admin/collection', '/assets/admin/signature']) {
      expect([url, (await get(url, mgr())).status]).toEqual([url, 404]);
    }
    for (const url of ['/assets/reissues', '/assets/submit', '/assets/edit-request', '/assets/admin/collection/reopen']) {
      expect([url, (await call(team.ctx, 'POST', url, { token: mgr(), body: {} })).status]).toEqual([url, 404]);
    }
  });
});

describe('shared assets', () => {
  let third: SessionResult;
  beforeEach(async () => {
    third = await signupAndJoin(team.ctx, 'U0000CCCC', 'member_2', team.code, mgr());
  });

  test('the asset manager writes shared assets; they come after their own in the same list, labelled 공용', async () => {
    dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', category: '서버', assetCode: 'SRV-1' }));
    const created = dataOf(await addItem(team.ctx, mgr(), { assetCode: 'A-1' }));
    dataOf(await addReissue(team.ctx, mgr(), { scope: 'shared', serial: 'S-R' }));
    dataOf(await addItem(team.ctx, mgr(), { assetCode: 'A-2' }));

    expect(codesOf(created)).toEqual(['A-1', 'SRV-1']);
    const view = await list('/assets/mine', mgr());
    expect(view.assets.map((asset) => [asset.assetCode, asset.ownerId, asset.ownerLabel, asset.reissue])).toEqual([
      ['A-1', team.manager.user.id, `manager_1 (${team.manager.user.name})`, false],
      ['A-2', team.manager.user.id, `manager_1 (${team.manager.user.name})`, false],
      ['SRV-1', null, '공용', false],
      ['', null, '공용', true],
    ]);
  });

  test('a member cannot see or write shared assets', async () => {
    const sharedId = dataOf(await addItem(team.ctx, mgr(), { scope: 'shared' })).assets[0]?.id ?? '';
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'B-1' }));

    expect(codesOf(await list('/assets/mine', mem()))).toEqual(['B-1']);
    expect(codesOf(await list('/assets/mine', third.token))).toEqual([]);
    expect(errorCodeOf(await addItem(team.ctx, mem(), { scope: 'shared' }))).toBe('FORBIDDEN');
    expect(errorCodeOf(await addReissue(team.ctx, mem(), { scope: 'shared' }))).toBe('FORBIDDEN');
    expect(
      errorCodeOf(
        await call(team.ctx, 'PUT', `/assets/items/${sharedId}`, { token: mem(), body: itemBody({ scope: 'shared' }) }),
      ),
    ).toBe('FORBIDDEN');
    // 내 것이라고 우겨도, 지우려 해도 없는 것으로 답한다.
    expect(
      errorCodeOf(await call(team.ctx, 'PUT', `/assets/items/${sharedId}`, { token: mem(), body: itemBody() })),
    ).toBe('ASSET_NOT_FOUND');
    expect(errorCodeOf(await call(team.ctx, 'DELETE', `/assets/items/${sharedId}`, { token: mem() }))).toBe(
      'ASSET_NOT_FOUND',
    );
    expect(codesOf(await list('/assets/mine', mgr()))).toHaveLength(1);
  });

  test('an asset cannot change scope when edited', async () => {
    const mineId = dataOf(await addItem(team.ctx, mgr(), { assetCode: 'A-1' })).assets[0]?.id ?? '';
    const sharedId = dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', assetCode: 'S-1' })).assets[1]?.id ?? '';

    expect(
      errorCodeOf(
        await call(team.ctx, 'PUT', `/assets/items/${mineId}`, { token: mgr(), body: itemBody({ scope: 'shared' }) }),
      ),
    ).toBe('ASSET_NOT_FOUND');
    expect(
      errorCodeOf(await call(team.ctx, 'PUT', `/assets/items/${sharedId}`, { token: mgr(), body: itemBody() })),
    ).toBe('ASSET_NOT_FOUND');
    const edited = dataOf(
      await call<AssetListDto>(team.ctx, 'PUT', `/assets/items/${sharedId}`, {
        token: mgr(),
        body: itemBody({ scope: 'shared', assetCode: 'S-2' }),
      }),
    );
    expect(codesOf(edited)).toEqual(['A-1', 'S-2']);
    const removed = dataOf(await call<AssetListDto>(team.ctx, 'DELETE', `/assets/items/${sharedId}`, { token: mgr() }));
    expect(codesOf(removed)).toEqual(['A-1']);
  });

  test('another team sees none of it', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    const sharedId = dataOf(await addItem(team.ctx, mgr(), { scope: 'shared' })).assets[0]?.id ?? '';
    const memberItemId = dataOf(await addItem(team.ctx, mem())).assets[0]?.id ?? '';

    // 다른 팀의 자산 관리자에게도 이 팀의 공용은 보이지 않는다.
    expect(await list('/assets/mine', other.admin.token)).toEqual({ assets: [] });
    expect(
      errorCodeOf(
        await call(team.ctx, 'PUT', `/assets/items/${sharedId}`, {
          token: other.admin.token,
          body: itemBody({ scope: 'shared' }),
        }),
      ),
    ).toBe('ASSET_NOT_FOUND');
    for (const id of [sharedId, memberItemId]) {
      expect(errorCodeOf(await call(team.ctx, 'DELETE', `/assets/items/${id}`, { token: other.admin.token }))).toBe(
        'ASSET_NOT_FOUND',
      );
    }
    expect(codesOf(await list('/assets/mine', mgr()))).toHaveLength(1);
  });

  test('when the role moves, shared assets move to the new holder\'s list and the old one loses them', async () => {
    dataOf(await addItem(team.ctx, mgr(), { scope: 'shared', assetCode: 'S-1' }));
    dataOf(await addItem(team.ctx, mgr(), { assetCode: 'A-1' }));
    dataOf(await addItem(team.ctx, mem(), { assetCode: 'B-1' }));

    dataOf(
      await call(team.ctx, 'POST', '/teams/mine/asset-manager', { token: mgr(), body: { userId: team.member.user.id } }),
    );

    expect(codesOf(await list('/assets/mine', mem()))).toEqual(['B-1', 'S-1']);
    expect(codesOf(await list('/assets/mine', mgr()))).toEqual(['A-1']);
    expect(errorCodeOf(await addItem(team.ctx, mgr(), { scope: 'shared' }))).toBe('FORBIDDEN');
    expect(errorCodeOf(await get('/assets/admin/team', mgr()))).toBe('FORBIDDEN');
  });
});
