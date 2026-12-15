import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  CHARACTER_PARTS,
  CHARACTER_SET,
  CHARACTER_SET_HEADER,
  CHARACTER_SET_SIZES,
  characterForSet,
  parseCharacterSet,
  type SessionResult,
  type TeamDto,
  type UserDto,
} from '@deeri/shared';
import { lowerCharacters } from '../src/lib/characterSet.js';
import { call, createTeamWithAdmin, createTestApp, dataOf, signupAndJoin, type TestContext } from './helpers/testApp.js';

const NEW = { [CHARACTER_SET_HEADER]: String(CHARACTER_SET) };
/** 2판에서 생긴 부품만 쓴 캐릭터 */
const FANCY = { body: 9, hat: 10, face: 4, neck: 3 };

describe('character sets: what each app version can read', () => {
  test('the current set matches the part lists, and the first set is what 0.1.18 shipped', () => {
    // 부품을 덧붙이고 판을 올리지 않으면 여기서 걸린다: 숫자를 고치지 말고 새 판(3)을 더한다.
    expect(CHARACTER_SET).toBe(2);
    expect(CHARACTER_SET_SIZES[2]).toEqual({ body: 12, hat: 13, face: 9, neck: 7 });
    expect({
      body: CHARACTER_PARTS.body.length,
      hat: CHARACTER_PARTS.hat.length,
      face: CHARACTER_PARTS.face.length,
      neck: CHARACTER_PARTS.neck.length,
    }).toEqual(CHARACTER_SET_SIZES[CHARACTER_SET]);
    expect(CHARACTER_SET_SIZES[1]).toEqual({ body: 6, hat: 6, face: 3, neck: 3 });
    expect(CHARACTER_PARTS.body.slice(0, 6)).toEqual(['고스트', '냥이', '깡통봇', '버섯', '삐약이', '문어']);
    expect(CHARACTER_PARTS.hat.slice(0, 6)).toEqual(['없음', '야구모자', '실크햇', '왕관', '비니', '새싹']);
    expect(CHARACTER_PARTS.face.slice(0, 3)).toEqual(['없음', '안경', '선글라스']);
    expect(CHARACTER_PARTS.neck.slice(0, 3)).toEqual(['없음', '보타이', '넥타이']);
  });

  test('reads the header leniently: missing or odd values mean the first set', () => {
    expect(parseCharacterSet(undefined)).toBe(1);
    expect(parseCharacterSet('')).toBe(1);
    expect(parseCharacterSet('abc')).toBe(1);
    expect(parseCharacterSet('0')).toBe(1);
    // 같은 헤더가 두 번 오면 Node가 이렇게 이어 붙인다: 읽지 못하면 옛 앱으로 본다(안전한 쪽).
    expect(parseCharacterSet('2, 2')).toBe(1);
    expect(parseCharacterSet('2')).toBe(2);
    expect(parseCharacterSet('99')).toBe(CHARACTER_SET);
  });

  test('lowers only the parts an older set does not know', () => {
    expect(characterForSet(FANCY, CHARACTER_SET)).toBe(FANCY);
    expect(characterForSet(FANCY, 1)).toEqual({ body: 0, hat: 0, face: 0, neck: 0 });
    expect(characterForSet({ body: 5, hat: 10, face: 2, neck: 6 }, 1)).toEqual({ body: 5, hat: 0, face: 2, neck: 0 });
    expect(characterForSet({ body: 5, hat: 5, face: 2, neck: 2 }, 1)).toEqual({ body: 5, hat: 5, face: 2, neck: 2 });
  });
});

describe('character sets: lowering a response', () => {
  test('finds characters at any depth and leaves everything else as it was', () => {
    const at = new Date(0);
    const payload = {
      success: true,
      data: { user: { nickname: '가', character: FANCY }, members: [{ character: FANCY, at }, { character: null }], character: 'text' },
    };

    const lowered = lowerCharacters(payload, 1) as typeof payload;

    expect(lowered.data.user).toEqual({ nickname: '가', character: { body: 0, hat: 0, face: 0, neck: 0 } });
    expect(lowered.data.members[0]?.character).toEqual({ body: 0, hat: 0, face: 0, neck: 0 });
    expect(lowered.data.members[0]?.at).toBe(at);
    expect(lowered.data.members[1]).toEqual({ character: null });
    expect(lowered.data.character).toBe('text');
    // 받은 값은 그대로다.
    expect(payload.data.user.character).toBe(FANCY);
  });
});

describe('character sets: responses to old and new apps', () => {
  let ctx: TestContext;
  let admin: SessionResult;
  let member: SessionResult;
  let team: TeamDto;
  beforeEach(async () => {
    ctx = await createTestApp();
    ({ admin, team } = await createTeamWithAdmin(ctx, 'U0000AAAA', 'admin_1', '캐릭터팀'));
    member = await signupAndJoin(ctx, 'U0000BBBB', 'member_1', team.code, admin.token);
    dataOf(await call(ctx, 'PUT', '/me/character', { token: member.token, body: { character: FANCY }, headers: NEW }));
  });
  afterEach(async () => {
    await ctx.app.close();
  });

  const me = async (token: string, headers?: Record<string, string>) =>
    dataOf(await call<UserDto>(ctx, 'GET', '/me', { token, ...(headers ? { headers } : {}) }));
  const memberOf = async (headers?: Record<string, string>) => {
    const mine = dataOf(await call<TeamDto>(ctx, 'GET', '/teams/mine', { token: admin.token, ...(headers ? { headers } : {}) }));
    return JSON.stringify(mine);
  };

  test('a new app reads the new parts as saved, its own and a teammate’s', async () => {
    expect((await me(member.token, NEW)).character).toEqual(FANCY);
    expect(await memberOf(NEW)).toContain(JSON.stringify(FANCY));
  });

  test('an old app (no header) gets parts it knows, so its screens keep working', async () => {
    expect((await me(member.token)).character).toEqual({ body: 0, hat: 0, face: 0, neck: 0 });
    expect(await memberOf()).not.toContain(JSON.stringify(FANCY));
    expect(await memberOf()).toContain(JSON.stringify({ body: 0, hat: 0, face: 0, neck: 0 }));
  });

  /** 0.1.18까지의 앱이 받아들이는 가장 큰 번호 */
  const OLD_LIMITS = { body: 5, hat: 5, face: 2, neck: 2 } as const;
  /** 응답 어디에든 옛 앱이 읽지 못하는 캐릭터가 있으면 그 자리를 모은다. */
  const unreadable = (value: unknown, path = ''): string[] => {
    if (Array.isArray(value)) return value.flatMap((entry, index) => unreadable(entry, `${path}[${index}]`));
    if (value === null || typeof value !== 'object') return [];
    const entries = Object.entries(value);
    const over = entries.some(([key, entry]) => key in OLD_LIMITS && typeof entry === 'number' && entry > OLD_LIMITS[key as keyof typeof OLD_LIMITS]);
    const isCharacter = Object.keys(OLD_LIMITS).every((key) => key in value);
    return [...(isCharacter && over ? [path] : []), ...entries.flatMap(([key, entry]) => unreadable(entry, `${path}.${key}`))];
  };
  /** 팀원이 보이는 화면들이 읽는 주소 */
  const ROUTES = [
    '/me',
    '/teams/mine',
    '/team-space/overview',
    '/board/posts',
    '/schedule',
    '/welfare/overview',
    '/welfare/admin/members',
    '/assets/overview',
    '/assets/admin/team',
    '/parking/overview',
    '/support/overview',
  ];

  test('no route hands an old app a character it cannot read', async () => {
    const seenByNew: string[] = [];
    for (const route of ROUTES) {
      for (const token of [admin.token, member.token]) {
        const fresh = (await call(ctx, 'GET', route, { token, headers: NEW })).body;
        const old = (await call(ctx, 'GET', route, { token })).body;

        if (unreadable(fresh).length > 0) seenByNew.push(route);
        expect(unreadable(old), route).toEqual([]);
      }
    }
    // 새 앱에는 실제로 새 부품이 내려간 주소가 있어야 이 검사가 뜻이 있다.
    expect(seenByNew).toContain('/me');
    expect(seenByNew).toContain('/teams/mine');
  });

  test('what is saved does not change when an old app reads it', async () => {
    await me(member.token);

    expect((await me(member.token, NEW)).character).toEqual(FANCY);
  });

  test('an old app keeps the parts it does know', async () => {
    const mixed = { body: 2, hat: 12, face: 1, neck: 2 };
    dataOf(await call(ctx, 'PUT', '/me/character', { token: member.token, body: { character: mixed }, headers: NEW }));

    expect((await me(member.token)).character).toEqual({ body: 2, hat: 0, face: 1, neck: 2 });
  });

  test('the answer to saving is lowered too for an old app', async () => {
    const saved = dataOf(
      await call<UserDto>(ctx, 'PUT', '/me/character', { token: member.token, body: { character: { body: 1, hat: 1, face: 1, neck: 1 } } }),
    );

    expect(saved.character).toEqual({ body: 1, hat: 1, face: 1, neck: 1 });
  });
});
