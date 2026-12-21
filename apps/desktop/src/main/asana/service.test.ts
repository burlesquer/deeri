import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ASANA_FLOORS, ASANA_WORKSPACE_GID, type AsanaBookingInput } from '../../common/asana';
import { fail, ok, type Result } from '../../common/result';
import type { AsanaClient, AsanaRequest } from './client';
import { ASANA_CONFLICT_MESSAGE, ASANA_REPEAT_CONFLICT_MESSAGE, ASANA_UNLINK_FAILED_MESSAGE, createAsanaService } from './service';
import { fakeFs, fakeSafeStorage } from './test-fakes';
import { createAsanaTokenVault } from './token-vault';

const TOKEN = '2/1203/secret-token-value-9f3a';
const NOW = new Date('2026-12-09T01:00:00.000Z'); // 한국 시간 12월 9일 10:00
const P16: string = ASANA_FLOORS[0].projectGid;
const P17: string = ASANA_FLOORS[1].projectGid;
const SECTIONS: Record<string, { gid: string; name: string }[]> = {
  [P16]: [{ gid: '161', name: 'NAVY ROOM' }, { gid: '162', name: 'BLUE ROOM' }, { gid: '169', name: '완료된 회의' }],
  [P17]: [{ gid: '171', name: 'GREEN ROOM' }],
  [ASANA_FLOORS[2].projectGid]: [{ gid: '181', name: 'RED ROOM' }, { gid: '189', name: '접견실 (외부손님 미팅 only)' }],
};
const kst = (day: string, hhmm: string): string => new Date(`${day}T${hhmm}:00+09:00`).toISOString();

interface RawTask {
  gid: string;
  name: string;
  start_at: string;
  due_at: string;
  assignee: { gid: string; name: string } | null;
  memberships: { project: { gid: string }; section: { gid: string } }[];
  custom_fields: unknown[];
  recurrence?: unknown;
}

const task = (gid: string, section: string, start: string, end: string, owner = 'ME', project = P16): RawTask => ({
  gid,
  name: `[${start}-${end}] 회의 ${gid}`,
  start_at: kst('2026-12-09', start),
  due_at: kst('2026-12-09', end),
  assignee: { gid: owner, name: owner === 'ME' ? '홍길동' : '이도윤' },
  memberships: [{ project: { gid: project }, section: { gid: section } }],
  custom_fields: [],
});

/** 기억만 하는 가짜 아사나 */
function fakeAsana(initial: RawTask[] = []) {
  const state = { tasks: [...initial], status: 200, calls: [] as AsanaRequest[] };
  const down = (): Result<never> | null =>
    state.status === 401 ? fail('ASANA_TOKEN_INVALID', 'x') : state.status === 500 ? fail('ASANA_UNAVAILABLE', 'x') : null;
  const find = (gid: string): RawTask | undefined => state.tasks.find((entry) => entry.gid === gid);
  const body = (input: AsanaRequest): Record<string, unknown> => (input.body ?? {}) as Record<string, unknown>;

  const client: AsanaClient = {
    async request(input) {
      state.calls.push(input);
      const failure = down();
      if (failure) return failure;
      const { method, path } = input;
      if (path === '/users/me') {
        return ok({ gid: 'ME', name: '홍길동', email: 'hong@example.com', workspaces: [{ gid: ASANA_WORKSPACE_GID, name: 'Withnetworks' }] });
      }
      if (method === 'POST' && path === '/tasks') {
        const data = body(input);
        const created = { ...task('900', '', '00:00', '00:00'), ...data, gid: '900', assignee: { gid: String(data['assignee']), name: '홍길동' } } as unknown as RawTask;
        created.memberships = (data['memberships'] as { project: string; section: string }[]).map((entry) => ({
          project: { gid: entry.project },
          section: { gid: entry.section },
        }));
        created.custom_fields = [];
        state.tasks.push(created);
        return ok(created);
      }
      const taskPath = /^\/tasks\/(\d+)(\/\w+)?$/.exec(path);
      const target = taskPath ? find(taskPath[1] ?? '') : undefined;
      if (taskPath && !target) return fail('ASANA_FORBIDDEN', 'x');
      if (target && method === 'GET') return ok(target);
      if (target && method === 'PUT') return ok(Object.assign(target, body(input), { custom_fields: [] }));
      if (target && method === 'DELETE') {
        state.tasks = state.tasks.filter((entry) => entry !== target);
        return ok({});
      }
      if (target && taskPath?.[2] === '/addProject') {
        target.memberships.push({ project: { gid: String(body(input)['project']) }, section: { gid: String(body(input)['section']) } });
        return ok({});
      }
      if (target && taskPath?.[2] === '/removeProject') {
        target.memberships = target.memberships.filter((entry) => entry.project.gid !== body(input)['project']);
        return ok({});
      }
      const section = /^\/sections\/(\d+)\/addTask$/.exec(path);
      const moved = section ? find(String(body(input)['task'])) : undefined;
      if (section && moved) {
        moved.memberships = moved.memberships.map((entry) => ({ ...entry, section: { gid: section[1] ?? '' } }));
        return ok({});
      }
      return fail('ASANA_UNAVAILABLE', 'unexpected');
    },
    async list(input) {
      state.calls.push({ ...input, method: 'GET' });
      const failure = down();
      if (failure) return failure;
      const project = /^\/projects\/(\d+)\/(\w+)$/.exec(input.path);
      if (project?.[2] === 'sections') return ok(SECTIONS[project[1] ?? ''] ?? []);
      if (project?.[2] === 'custom_field_settings') {
        return ok([
          { custom_field: { gid: `7${project[1]?.slice(-3)}`, name: '참석자', resource_subtype: 'people' } },
          {
            custom_field: {
              gid: `8${project[1]?.slice(-3)}`,
              name: '회의실',
              resource_subtype: 'enum',
              enum_options: [{ gid: '5551', name: '[16층] NAVY ROOM', enabled: true }, { gid: '5552', name: '[16층] BLUE ROOM', enabled: true }],
            },
          },
        ]);
      }
      if (project?.[2] === 'tasks') {
        return ok(state.tasks.filter((entry) => entry.memberships.some((membership) => membership.project.gid === project[1])));
      }
      if (input.path === `/workspaces/${ASANA_WORKSPACE_GID}/users`) return ok([{ gid: '2', name: '이도윤' }, { gid: '1', name: '김하늘' }, { junk: 1 }]);
      return fail('ASANA_UNAVAILABLE', 'unexpected');
    },
  };
  return { client, state };
}

const input = (patch: Partial<AsanaBookingInput> = {}): AsanaBookingInput => ({
  floor: '16',
  roomGid: '161',
  day: '2026-12-09',
  startMin: 14 * 60,
  endMin: 15 * 60,
  title: '주간 회의',
  attendeeGids: ['1', '2', '1'],
  ...patch,
});

function setup(initial: RawTask[] = []) {
  const asana = fakeAsana(initial);
  const { fs, files } = fakeFs();
  const onChanged = vi.fn();
  const service = createAsanaService({
    client: asana.client,
    vault: createAsanaTokenVault({ safeStorage: fakeSafeStorage(), fs, dir: '/userData/asana' }),
    onChanged,
    now: () => NOW,
  });
  return { ...asana, service, onChanged, files, fs };
}

async function verified(initial: RawTask[] = []) {
  const context = setup(initial);
  await context.service.verify('u1', TOKEN);
  context.onChanged.mockClear();
  context.state.calls.length = 0;
  return context;
}

const code = (result: Result<unknown>): string | null => (result.ok ? null : result.error.code);

describe('asana service: account', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('starts with no account and locks every call', async () => {
    const { service, state } = setup();

    expect(await service.overview('u1')).toEqual({ status: 'none' });
    expect(await service.account('u1')).toEqual({ status: 'none', verified: null });
    expect(code(await service.day('u1', { floor: '16', day: '2026-12-09' }))).toBe('ASANA_NOT_VERIFIED');
    expect(code(await service.create('u1', input()))).toBe('ASANA_NOT_VERIFIED');
    expect(state.calls).toHaveLength(0);
  });

  it('verifies a token with /users/me, stores it, and never hands it back', async () => {
    const { service, onChanged, state } = setup();

    const result = await service.verify('u1', TOKEN);

    expect(state.calls[0]).toMatchObject({ method: 'GET', path: '/users/me', token: TOKEN });
    expect(result).toEqual({
      ok: true,
      data: {
        status: 'verified',
        verified: {
          name: '홍길동',
          email: 'hong@example.com',
          workspaceName: 'Withnetworks',
          tokenMasked: '••••9f3a',
          verifiedAt: NOW.toISOString(),
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(JSON.stringify(await service.account('u1'))).not.toContain(TOKEN);
    expect(await service.overview('u1')).toEqual({ status: 'verified' });
    expect(await service.overview('u2')).toEqual({ status: 'none' });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('keeps the old token when a new one is refused', async () => {
    const { service, state, onChanged } = await verified();
    state.status = 401;

    expect(code(await service.verify('u1', 'bad-token'))).toBe('ASANA_TOKEN_INVALID');

    state.status = 200;
    expect(await service.overview('u1')).toEqual({ status: 'verified' });
    expect((await service.day('u1', { floor: '16', day: '2026-12-09' })).ok).toBe(true);
    expect(state.calls.at(-1)?.token).toBe(TOKEN);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('refuses an account outside the meeting-room workspace', async () => {
    const { service, client } = setup();
    vi.spyOn(client, 'request').mockResolvedValue(ok({ gid: 'X', name: '외부인', workspaces: [{ gid: '1', name: 'Other' }] }));

    expect(code(await service.verify('u1', TOKEN))).toBe('ASANA_FORBIDDEN');
    expect(await service.overview('u1')).toEqual({ status: 'none' });
  });

  it('marks the account for re-verification when Asana rejects the stored token', async () => {
    const { service, state, onChanged } = await verified();
    state.status = 401;

    expect(code(await service.day('u1', { floor: '16', day: '2026-12-09' }))).toBe('ASANA_TOKEN_INVALID');

    expect(await service.overview('u1')).toEqual({ status: 'invalid' });
    expect(onChanged).toHaveBeenCalledTimes(1);
    state.status = 200;
    const before = state.calls.length;
    expect(code(await service.mine('u1'))).toBe('ASANA_TOKEN_INVALID');
    expect(state.calls).toHaveLength(before);
    expect((await service.verify('u1', TOKEN)).ok).toBe(true);
    expect(await service.overview('u1')).toEqual({ status: 'verified' });
  });

  it('leaves a newly verified token alone when an old request is rejected late', async () => {
    const { service, client, state, onChanged } = await verified();
    const realList = client.list.bind(client);
    vi.spyOn(client, 'list').mockImplementationOnce(async () => {
      await service.verify('u1', 'new-token-1234');
      onChanged.mockClear();
      return fail('ASANA_TOKEN_INVALID', 'x');
    });

    expect(code(await service.day('u1', { floor: '16', day: '2026-12-09' }))).toBe('ASANA_TOKEN_INVALID');

    expect(await service.overview('u1')).toEqual({ status: 'verified' });
    expect(onChanged).not.toHaveBeenCalled();
    vi.mocked(client.list).mockImplementation(realList);
    await service.day('u1', { floor: '16', day: '2026-12-09' });
    expect(state.calls.at(-1)?.token).toBe('new-token-1234');
  });

  it('does not lock the account on other failures', async () => {
    const { service, state, onChanged } = await verified();
    state.status = 500;

    expect(code(await service.day('u1', { floor: '16', day: '2026-12-09' }))).toBe('ASANA_UNAVAILABLE');
    expect(await service.overview('u1')).toEqual({ status: 'verified' });
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('forgets a user', async () => {
    const { service, files } = await verified();

    service.forget('u1');

    expect(files.size).toBe(0);
    expect(await service.overview('u1')).toEqual({ status: 'none' });
  });

  it('unlinks: removes the token from this PC, locks again, and tells both windows', async () => {
    const { service, files, onChanged, state } = await verified();
    await service.verify('u2', TOKEN);
    onChanged.mockClear();
    state.calls.length = 0;

    const result = await service.unlink('u1');

    expect(result).toEqual({ ok: true, data: { status: 'none', verified: null } });
    expect(files.size).toBe(1);
    expect(await service.overview('u1')).toEqual({ status: 'none' });
    expect(await service.overview('u2')).toEqual({ status: 'verified' });
    expect(code(await service.day('u1', { floor: '16', day: '2026-12-09' }))).toBe('ASANA_NOT_VERIFIED');
    // 아사나에는 알리지 않는다: 토큰은 사용자가 개발자 콘솔에서 직접 지운다.
    expect(state.calls).toHaveLength(0);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('unlinks an account that needs re-verification', async () => {
    const { service, state, onChanged } = await verified();
    state.status = 401;
    await service.day('u1', { floor: '16', day: '2026-12-09' });
    onChanged.mockClear();

    expect((await service.unlink('u1')).ok).toBe(true);

    expect(await service.overview('u1')).toEqual({ status: 'none' });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('does not reuse the floor cache of the unlinked token', async () => {
    const { service, state } = await verified();
    await service.day('u1', { floor: '16', day: '2026-12-09' });
    await service.unlink('u1');
    await service.verify('u1', 'new-token-1234');
    state.calls.length = 0;

    await service.day('u1', { floor: '16', day: '2026-12-09' });

    expect(state.calls.some((call) => call.path === `/projects/${P16}/sections`)).toBe(true);
    expect(state.calls.every((call) => call.token === 'new-token-1234')).toBe(true);
  });

  it('succeeds quietly when there is nothing to unlink', async () => {
    const { service, onChanged } = setup();

    expect(await service.unlink('u1')).toEqual({ ok: true, data: { status: 'none', verified: null } });
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('reports a failure and stays verified when the token file cannot be removed', async () => {
    const { service, fs, onChanged } = await verified();
    vi.mocked(fs.rmSync).mockImplementation(() => {
      throw new Error('EPERM');
    });

    const result = await service.unlink('u1');

    expect(code(result)).toBe('INTERNAL');
    expect(result.ok ? '' : result.error.message).toBe(ASANA_UNLINK_FAILED_MESSAGE);
    expect(await service.overview('u1')).toEqual({ status: 'verified' });
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe('asana service: rooms', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('shows the rooms of a floor with that day\'s bookings, without reception or done sections', async () => {
    const other = { ...task('3', '161', '11:00', '12:00'), start_at: kst('2026-12-10', '11:00'), due_at: kst('2026-12-10', '12:00') };
    const { service } = await verified([task('2', '162', '13:00', '14:00', 'OTHER'), task('1', '161', '11:00', '12:00'), other]);

    const day = await service.day('u1', { floor: '16', day: '2026-12-09' });

    expect(day.ok && day.data.rooms).toEqual([{ gid: '161', name: 'NAVY ROOM' }, { gid: '162', name: 'BLUE ROOM' }]);
    expect(day.ok && day.data.bookings.map((entry) => [entry.gid, entry.mine])).toEqual([['1', true], ['2', false]]);
    const reception = await service.day('u1', { floor: '18', day: '2026-12-09' });
    expect(reception.ok && reception.data.rooms).toEqual([{ gid: '181', name: 'RED ROOM' }]);
  });

  it('asks only for unfinished tasks and remembers a floor\'s sections', async () => {
    const { service, state } = await verified();

    await service.day('u1', { floor: '16', day: '2026-12-09' });
    await service.day('u1', { floor: '16', day: '2026-12-10' });

    const paths = state.calls.map((call) => call.path);
    expect(paths.filter((path) => path.endsWith('/sections'))).toHaveLength(1);
    expect(paths.filter((path) => path.endsWith('/tasks'))).toHaveLength(2);
    expect(state.calls.find((call) => call.path.endsWith('/tasks'))?.query).toMatchObject({ completed_since: 'now' });
  });

  it('lists my upcoming bookings across floors, soonest first', async () => {
    const { service } = await verified([
      task('4', '171', '16:00', '17:00', 'ME', P17),
      task('1', '161', '08:00', '09:30'),
      task('2', '161', '09:30', '10:30'),
      task('3', '162', '13:00', '14:00', 'OTHER'),
    ]);

    const mine = await service.mine('u1');

    expect(mine.ok && mine.data.map((entry) => `${entry.floor}:${entry.gid}`)).toEqual(['16:2', '17:4']);
  });

  it('also lists upcoming meetings I attend, but still refuses to change or delete them', async () => {
    const attending = (raw: RawTask, ...gids: string[]): RawTask => ({
      ...raw,
      custom_fields: [{ gid: 'F1', name: '참석자', resource_subtype: 'people', people_value: gids.map((gid) => ({ gid, name: gid })) }],
    });
    const { service, state } = await verified([
      attending(task('5', '171', '15:00', '16:00', 'OTHER', P17), 'A', 'ME'),
      task('2', '161', '09:30', '10:30'),
      attending(task('3', '162', '13:00', '14:00', 'OTHER'), 'A'),
      attending(task('1', '161', '08:00', '09:30', 'OTHER'), 'ME'),
    ]);

    const mine = await service.mine('u1');

    expect(mine.ok && mine.data.map((entry) => [entry.gid, entry.mine, entry.attending])).toEqual([
      ['2', true, false],
      ['5', false, true],
    ]);
    const input = { gid: '5', floor: '17' as const, roomGid: '171', day: '2026-12-09', startMin: 900, endMin: 960, title: '바꾼 제목', attendeeGids: [] };
    expect(code(await service.update('u1', input))).toBe('ASANA_FORBIDDEN');
    expect(code(await service.remove('u1', '5'))).toBe('ASANA_FORBIDDEN');
    expect(state.tasks.map((entry) => entry.gid)).toContain('5');
  });

  it('lists people sorted by name, skipping broken entries', async () => {
    const { service } = await verified();

    expect(await service.people('u1')).toEqual({ ok: true, data: [{ gid: '1', name: '김하늘' }, { gid: '2', name: '이도윤' }] });
  });
});

describe('asana service: booking', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('creates a task in the room section, assigned to me, with the time in its name and fields', async () => {
    const { service, state } = await verified();

    const created = await service.create('u1', input());

    const post = state.calls.find((call) => call.method === 'POST');
    expect(post?.path).toBe('/tasks');
    expect(post?.body).toEqual({
      name: '[14:00-15:00] 주간 회의',
      start_at: '2026-12-09T05:00:00.000Z',
      due_at: '2026-12-09T06:00:00.000Z',
      assignee: 'ME',
      workspace: ASANA_WORKSPACE_GID,
      memberships: [{ project: P16, section: '161' }],
      custom_fields: { [`7${P16.slice(-3)}`]: ['1', '2'], [`8${P16.slice(-3)}`]: '5551' },
    });
    expect(created.ok && created.data).toMatchObject({ gid: '900', title: '주간 회의', roomGid: '161', startMin: 840, endMin: 900, mine: true });
  });

  it('names the workspace when creating, because Asana refuses a task without one', async () => {
    const { service, state } = await verified();

    await service.create('u1', input());

    const sent = state.calls.find((call) => call.method === 'POST' && call.path === '/tasks')?.body as Record<string, unknown>;
    expect(sent['workspace']).toBe(ASANA_WORKSPACE_GID);
    expect(sent['memberships']).toEqual([{ project: P16, section: '161' }]);
  });

  it('refuses a time that overlaps another meeting in the same room', async () => {
    const { service, state } = await verified([task('1', '161', '14:30', '15:30', 'OTHER')]);

    expect(code(await service.create('u1', input()))).toBe('ASANA_CONFLICT');
    expect(state.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('allows the same time in another room, and back-to-back meetings', async () => {
    const { service } = await verified([task('1', '162', '14:00', '15:00', 'OTHER'), task('2', '161', '15:00', '16:00', 'OTHER')]);

    expect((await service.create('u1', input())).ok).toBe(true);
  });

  it('refuses a time that already ended, an unknown room, and the reception room', async () => {
    const { service } = await verified();

    expect(code(await service.create('u1', input({ startMin: 540, endMin: 600 })))).toBe('VALIDATION');
    expect(code(await service.create('u1', input({ roomGid: '999' })))).toBe('VALIDATION');
    expect(code(await service.create('u1', input({ floor: '18', roomGid: '189' })))).toBe('VALIDATION');
  });

  it('updates my booking in place, ignoring its own old time when checking overlap', async () => {
    const { service, state } = await verified([task('1', '161', '14:00', '15:00')]);

    const updated = await service.update('u1', { ...input({ startMin: 870, endMin: 930, title: '바뀐 제목' }), gid: '1' });

    const put = state.calls.find((call) => call.method === 'PUT');
    expect(put?.path).toBe('/tasks/1');
    expect(put?.body).toMatchObject({ name: '[14:30-15:30] 바뀐 제목', start_at: '2026-12-09T05:30:00.000Z' });
    expect(put?.body).not.toHaveProperty('assignee');
    expect(state.calls.some((call) => call.path.includes('addTask'))).toBe(false);
    expect(updated.ok && updated.data).toMatchObject({ title: '바뀐 제목', startMin: 870, endMin: 930 });
  });

  it('moves the task when the room or the floor changes', async () => {
    const { service, state } = await verified([task('1', '161', '14:00', '15:00')]);

    await service.update('u1', { ...input({ roomGid: '162' }), gid: '1' });
    expect(state.calls.find((call) => call.path === '/sections/162/addTask')?.body).toEqual({ task: '1' });

    const moved = await service.update('u1', { ...input({ floor: '17', roomGid: '171' }), gid: '1' });
    expect(state.calls.find((call) => call.path === '/tasks/1/addProject')?.body).toEqual({ project: P17, section: '171' });
    expect(state.calls.find((call) => call.path === '/tasks/1/removeProject')?.body).toEqual({ project: P16 });
    expect(moved.ok && moved.data).toMatchObject({ floor: '17', roomGid: '171' });
  });

  it('puts the task back in its old room when the time could not be saved', async () => {
    const { service, client, state } = await verified([task('1', '161', '14:00', '15:00')]);
    const realRequest = client.request.bind(client);
    vi.spyOn(client, 'request').mockImplementation((request) =>
      request.method === 'PUT' ? Promise.resolve(fail('ASANA_UNAVAILABLE', 'x')) : realRequest(request),
    );

    expect(code(await service.update('u1', { ...input({ roomGid: '162', startMin: 900, endMin: 960 }), gid: '1' }))).toBe('ASANA_UNAVAILABLE');

    expect(state.tasks[0]?.memberships).toEqual([{ project: { gid: P16 }, section: { gid: '161' } }]);
    expect(state.tasks[0]?.start_at).toBe(kst('2026-12-09', '14:00'));
  });

  it('refuses to update or delete a booking that is not mine, or a task outside the room projects', async () => {
    const stray = { ...task('7', '1', '14:00', '15:00'), memberships: [{ project: { gid: '424242' }, section: { gid: '1' } }] };
    const { service, state } = await verified([task('1', '161', '16:00', '17:00', 'OTHER'), stray]);

    expect(code(await service.update('u1', { ...input(), gid: '1' }))).toBe('ASANA_FORBIDDEN');
    expect(code(await service.remove('u1', '1'))).toBe('ASANA_FORBIDDEN');
    expect(code(await service.remove('u1', '7'))).toBe('ASANA_FORBIDDEN');
    expect(state.calls.some((call) => call.method === 'PUT' || call.method === 'DELETE')).toBe(false);
    expect(state.tasks).toHaveLength(2);
  });

  it('refuses an update into someone else\'s time', async () => {
    const { service } = await verified([task('1', '161', '14:00', '15:00'), task('2', '161', '16:00', '17:00', 'OTHER')]);

    expect(code(await service.update('u1', { ...input({ startMin: 960, endMin: 1020 }), gid: '1' }))).toBe('ASANA_CONFLICT');
  });

  const WEDNESDAYS = { type: 'weekly' as const, weekdays: [3], every: 1 };
  const WEDNESDAYS_WIRE = { type: 'weekly', data: { days_of_week: [3], frequency: 1 } };
  const nextWeekTask = (): RawTask => ({
    ...task('5', '161', '14:30', '15:30', 'OTHER'),
    start_at: kst('2026-12-16', '14:30'),
    due_at: kst('2026-12-16', '15:30'),
  });
  const message = (result: Result<unknown>): string | null => (result.ok ? null : result.error.message);
  const sent = (state: { calls: AsanaRequest[] }, method: string): Record<string, unknown>[] =>
    state.calls.filter((call) => call.method === method && call.path.startsWith('/tasks')).map((call) => (call.body ?? {}) as Record<string, unknown>);

  it('lists the days on which a repeat would run into another meeting', async () => {
    const { service } = await verified([nextWeekTask()]);
    const slot = { floor: '16' as const, roomGid: '161', day: '2026-12-09', repeat: WEDNESDAYS, ignoreGid: null };

    const afternoon = await service.repeatCheck('u1', { ...slot, startMin: 840, endMin: 900 });
    const morning = await service.repeatCheck('u1', { ...slot, startMin: 540, endMin: 600 });

    expect(afternoon.ok && afternoon.data).toEqual([{ day: '2026-12-16', title: '회의 5', ownerName: '이도윤' }]);
    expect(morning.ok && morning.data).toEqual([]);
    expect(code(await service.repeatCheck('u1', { ...slot, roomGid: '999', startMin: 840, endMin: 900 }))).toBe('VALIDATION');
  });

  it('books a repeat as a single task that carries the repeat', async () => {
    const { service, state } = await verified();

    const made = await service.create('u1', input({ repeat: WEDNESDAYS }));

    expect(made.ok && made.data.repeat).toEqual(WEDNESDAYS);
    expect(made.ok && made.data.planned).toBe(false);
    expect(state.tasks).toHaveLength(1);
    expect(sent(state, 'POST')[0]?.['recurrence']).toEqual(WEDNESDAYS_WIRE);
  });

  it('fits a repeat to the day of the meeting before writing it', async () => {
    const { service, state } = await verified();

    await service.create('u1', input({ repeat: { type: 'weekly', weekdays: [1, 1], every: 1 } }));
    await service.create('u1', input({ startMin: 960, endMin: 1020, repeat: { type: 'monthlyDate', date: 30, every: 1 } }));

    expect(sent(state, 'POST').map((body) => body['recurrence'])).toEqual([
      { type: 'weekly', data: { days_of_week: [3], frequency: 1 } },
      { type: 'monthly', data: { date: 9, frequency: 1 } },
    ]);
  });

  it('sends no repeat for a booking that does not repeat', async () => {
    const { service, state } = await verified();

    await service.create('u1', input({ repeat: null }));
    await service.create('u1', input({ startMin: 960, endMin: 1020 }));

    expect(sent(state, 'POST').map((body) => 'recurrence' in body)).toEqual([false, false]);
  });

  it('refuses a repeat that would run into another meeting on a later day', async () => {
    const { service, state } = await verified([nextWeekTask()]);

    const made = await service.create('u1', input({ repeat: WEDNESDAYS }));

    expect(code(made)).toBe('ASANA_CONFLICT');
    expect(message(made)).toBe(ASANA_REPEAT_CONFLICT_MESSAGE);
    expect(sent(state, 'POST')).toHaveLength(0);
    // 반복하지 않으면 그날 하루는 비어 있다.
    expect((await service.create('u1', input())).ok).toBe(true);
  });

  it('keeps the later days of a repeating meeting taken and shows them as planned', async () => {
    const weeklyTask = { ...task('5', '161', '14:00', '15:00', 'OTHER'), recurrence: WEDNESDAYS_WIRE };
    const { service } = await verified([weeklyTask]);

    const nextWeek = await service.day('u1', { floor: '16', day: '2026-12-16' });
    const clash = await service.create('u1', input({ day: '2026-12-16' }));

    expect(nextWeek.ok && nextWeek.data.bookings).toMatchObject([{ gid: '5', day: '2026-12-16', planned: true, repeat: WEDNESDAYS }]);
    expect(code(clash)).toBe('ASANA_CONFLICT');
    expect(message(clash)).toBe(ASANA_CONFLICT_MESSAGE);
    // 석 달 너머는 내다보지 않는다.
    const far = await service.day('u1', { floor: '16', day: '2027-03-10' });
    expect(far.ok && far.data.bookings).toEqual([]);
  });

  it('leaves the repeat alone when an update does not mention or change it', async () => {
    const mine = { ...task('1', '161', '14:00', '15:00'), recurrence: WEDNESDAYS_WIRE };
    const { service, state } = await verified([mine]);

    const renamed = await service.update('u1', { ...input({ title: '바꾼 제목' }), gid: '1' });
    const same = await service.update('u1', { ...input({ repeat: WEDNESDAYS }), gid: '1' });

    expect(renamed.ok && renamed.data.repeat).toEqual(WEDNESDAYS);
    expect(same.ok).toBe(true);
    expect(sent(state, 'PUT').map((body) => 'recurrence' in body)).toEqual([false, false]);
  });

  it('changes the repeat or turns it off on update', async () => {
    const mine = { ...task('1', '161', '14:00', '15:00'), recurrence: WEDNESDAYS_WIRE };
    const { service, state } = await verified([mine]);

    const monthly = await service.update('u1', { ...input({ repeat: { type: 'monthlyDate', date: 9, every: 1 } }), gid: '1' });
    const off = await service.update('u1', { ...input({ repeat: null }), gid: '1' });

    expect(monthly.ok && monthly.data.repeat).toEqual({ type: 'monthlyDate', date: 9, every: 1 });
    expect(off.ok && off.data.repeat).toBeNull();
    expect(sent(state, 'PUT').map((body) => body['recurrence'])).toEqual([
      { type: 'monthly', data: { date: 9, frequency: 1 } },
      { type: 'never' },
    ]);
  });

  it('checks the later days of my repeat only when its time or rule changes', async () => {
    const mine = { ...task('1', '161', '14:00', '15:00'), recurrence: WEDNESDAYS_WIRE };
    const { service } = await verified([mine, nextWeekTask()]);

    const renamed = await service.update('u1', { ...input({ title: '바꾼 제목' }), gid: '1' });
    const longer = await service.update('u1', { ...input({ endMin: 930 }), gid: '1' });

    expect(renamed.ok).toBe(true);
    expect(message(longer)).toBe(ASANA_REPEAT_CONFLICT_MESSAGE);
  });

  it('deletes my booking', async () => {
    const { service, state } = await verified([task('1', '161', '14:00', '15:00')]);

    expect(await service.remove('u1', '1')).toEqual({ ok: true, data: { ok: true } });
    expect(state.tasks).toHaveLength(0);
  });
});
