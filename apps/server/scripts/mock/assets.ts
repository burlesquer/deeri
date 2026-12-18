import type { AssetListDto, AssetTeamDto } from '@deeri/shared';
import type { MockActor } from './actor.js';
import { MOCK_ADMIN_LOGIN, MOCK_AWAY_LOGIN } from './plan.js';
import { MOCK_SIGNATURE } from './signature.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const COLLECTIONS = '/assets/admin/collections';

/** 기한 안에 서명하지 않은 사람들 */
const MISSED = ['mock_member2', MOCK_AWAY_LOGIN];
/** 서명하고 기한이 지난 뒤에 목록을 고친 사람 */
const CHANGED_LATER = 'mock_member1';
/** 목록이 두 쪽을 넘는 사람 */
const MANY_ITEMS = 'mock_member5';
const MANY_COUNT = 9;

const item = (category: string, assetCode: string, extra: object = {}) => ({
  scope: 'mine',
  category,
  assetCode,
  purpose: '사무용',
  ...extra,
});

const code = (person: number, index: number): string => `MOCK${String(person * 100 + index).padStart(6, '0')}`;

async function addItems(actor: MockActor, people: readonly string[]): Promise<void> {
  const add = (loginId: string, body: object) => actor.as(loginId, 'POST', '/assets/items', body);
  for (const [index, loginId] of people.entries()) {
    const person = index + 1;
    await add(loginId, item('노트북', code(person, 1)));
    await add(loginId, item('모니터', code(person, 2), { note: index % 2 === 0 ? '27인치' : '' }));
    if (loginId !== MANY_ITEMS) continue;
    for (let more = 3; more <= MANY_COUNT; more += 1) await add(loginId, item('서버', code(person, more), { note: `시험 장비 ${more}` }));
  }
  await add(MOCK_ADMIN_LOGIN, item('GPU 서버', code(90, 1), { scope: 'shared', note: '전산실' }));
  await add(
    'mock_member3',
    item('모니터', '', { reissue: true, serial: 'SN-MOCK-01', request: '스티커가 떨어졌습니다.' }),
  );
}

async function request(actor: MockActor, deadline: number): Promise<string> {
  const body = { deadline: new Date(deadline).toISOString() };
  const team = await actor.as<AssetTeamDto>(MOCK_ADMIN_LOGIN, 'POST', COLLECTIONS, body);
  if (!team.collection) throw new Error('mock seed: no asset collection');
  return team.collection.id;
}

async function sign(actor: MockActor, loginId: string): Promise<void> {
  const { assets } = await actor.as<AssetListDto>(loginId, 'GET', '/assets/mine');
  await actor.as(loginId, 'POST', '/assets/confirm', { strokes: MOCK_SIGNATURE, assetIds: assets.map(({ id }) => id) });
}

/**
 * 자산: 모두 서명한 취합, 회수한 취합, 그리고 어제 기한이 지난 최근 취합.
 * 최근 취합에는 서명하지 못한 사람이 둘 있고, 한 사람은 서명한 뒤에 목록을 고쳤다(서명 후 내용 바뀜).
 */
export async function seedAssets(actor: MockActor, people: readonly string[], now: number): Promise<void> {
  actor.goTo(now - 45 * DAY);
  await addItems(actor, people);

  actor.goTo(now - 40 * DAY);
  await request(actor, now - 37 * DAY);
  actor.goTo(now - 39 * DAY);
  for (const loginId of people) await sign(actor, loginId);

  actor.goTo(now - 20 * DAY);
  const recalled = await request(actor, now - 18 * DAY);
  actor.goTo(now - 20 * DAY + HOUR);
  await actor.as(MOCK_ADMIN_LOGIN, 'POST', `${COLLECTIONS}/${recalled}/recall`);

  actor.goTo(now - 4 * DAY);
  await request(actor, now - DAY);
  actor.goTo(now - 3 * DAY);
  for (const loginId of people.filter((person) => !MISSED.includes(person))) await sign(actor, loginId);

  actor.goTo(now - 3 * HOUR);
  await actor.as(CHANGED_LATER, 'POST', '/assets/items', item('모니터', code(80, 1), { note: '새로 받은 모니터' }));
}
