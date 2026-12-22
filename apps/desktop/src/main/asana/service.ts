import {
  ASANA_FLOOR_IDS,
  ASANA_WORKSPACE_GID,
  type AsanaAccountView,
  type AsanaBooking,
  type AsanaBookingInput,
  type AsanaBookingUpdateInput,
  type AsanaDayQuery,
  type AsanaDayView,
  type AsanaFloorId,
  type AsanaOverview,
  type AsanaPerson,
  type AsanaRepeat,
  type AsanaRepeatCheckInput,
  type AsanaRepeatClash,
} from '../../common/asana';
import { anchorRepeat, repeatDaysAfter, repeatHorizon } from '../../common/asana-repeat';
import { kstToday, taskName, toIso } from '../../common/asana-time';
import { fail, ok, type Result } from '../../common/result';
import { logError } from '../log';
import { ASANA_FORBIDDEN_MESSAGE, ASANA_UNAVAILABLE_MESSAGE, type AsanaClient } from './client';
import { loadFloor, roomOptionGid, type FloorInfo } from './floors';
import { byTime, meSchema, parseEach, taskSchema, TASK_FIELDS, toBooking, toPerson, type AsanaTask } from './mapping';
import { clashesOf, toRecurrence, withPlanned } from './recurrence';
import type { AsanaTokenVault, StoredAsanaAccount } from './token-vault';

export const ASANA_NOT_VERIFIED_MESSAGE = '아사나 계정을 먼저 등록해 주세요.';
export const ASANA_REVERIFY_MESSAGE = '토큰 확인이 필요합니다. 다시 인증해 주세요.';
export const ASANA_NO_WORKSPACE_MESSAGE = '이 토큰의 계정은 회의실 예약 워크스페이스에 들어 있지 않습니다.';
export const ASANA_SAVE_FAILED_MESSAGE = '토큰을 이 PC에 저장하지 못했습니다. 다시 시도해 주세요.';
export const ASANA_UNLINK_FAILED_MESSAGE = '이 PC에 저장한 토큰을 지우지 못했습니다. 다시 시도해 주세요.';
export const ASANA_CONFLICT_MESSAGE = '그 시간에 이미 다른 회의가 있습니다. 시간을 다시 골라 주세요.';
export const ASANA_PAST_MESSAGE = '이미 지난 시간에는 예약할 수 없습니다.';
export const ASANA_ROOM_MISSING_MESSAGE = '회의실을 찾을 수 없습니다. 다시 골라 주세요.';
export const ASANA_REPEAT_CONFLICT_MESSAGE = '반복하는 날 중에 다른 회의와 겹치는 날이 있습니다. 반복 설정을 확인해 주세요.';
export const ASANA_NOT_MINE_MESSAGE = '내가 담당자인 예약만 고치거나 지울 수 있습니다.';

const MASK = '••••';
const MASK_TAIL = 4;
const maskToken = (token: string): string => `${MASK}${token.slice(-MASK_TAIL)}`;

export interface AsanaServiceOptions {
  client: AsanaClient;
  vault: AsanaTokenVault;
  /** 계정 상태가 바뀌었다: 펫 메뉴의 잠금과 느낌표를 새로 맞춘다. */
  onChanged: () => void;
  now?: () => Date;
}

export interface AsanaService {
  overview(userId: string): Promise<AsanaOverview>;
  /** 인증한 아사나 계정 번호. 인증 전이거나 재인증이 필요하면 null. 아사나에 묻지 않는다. */
  userGid(userId: string): Promise<string | null>;
  account(userId: string): Promise<AsanaAccountView>;
  verify(userId: string, token: string): Promise<Result<AsanaAccountView>>;
  /** 인증 해제: 이 PC의 토큰만 지운다. 아사나의 토큰은 그대로이므로 사용자가 개발자 콘솔에서 따로 지운다. */
  unlink(userId: string): Promise<Result<AsanaAccountView>>;
  day(userId: string, query: AsanaDayQuery): Promise<Result<AsanaDayView>>;
  mine(userId: string): Promise<Result<readonly AsanaBooking[]>>;
  people(userId: string): Promise<Result<readonly AsanaPerson[]>>;
  create(userId: string, input: AsanaBookingInput): Promise<Result<AsanaBooking>>;
  update(userId: string, input: AsanaBookingUpdateInput): Promise<Result<AsanaBooking>>;
  remove(userId: string, gid: string): Promise<Result<{ ok: true }>>;
  /** 그 시간으로 반복하면 앞으로 석 달 동안 다른 회의와 겹치는 날들. 없으면 빈 목록 */
  repeatCheck(userId: string, input: AsanaRepeatCheckInput): Promise<Result<readonly AsanaRepeatClash[]>>;
  /** 탈퇴한 사용자의 토큰을 이 PC에서 지운다. */
  forget(userId: string): void;
}

const toView = (stored: StoredAsanaAccount | null): AsanaAccountView => {
  if (!stored) return { status: 'none', verified: null };
  return {
    status: stored.invalid ? 'invalid' : 'verified',
    verified: {
      name: stored.name,
      email: stored.email,
      workspaceName: stored.workspaceName,
      tokenMasked: maskToken(stored.token),
      verifiedAt: stored.verifiedAt,
    },
  };
};

/**
 * 회의실 예약. 토큰은 보관함에서 꺼내 아사나 호출에만 쓴다.
 * 아사나가 토큰을 거절하면(401) 계정을 "재인증 필요"로 표시해 두고 메뉴를 잠근다.
 */
export function createAsanaService({ client, vault, onChanged, now = () => new Date() }: AsanaServiceOptions): AsanaService {
  /** 층의 룸과 필드는 자주 바뀌지 않는다: 토큰이 바뀔 때까지 기억해 둔다. */
  const floors = new Map<string, FloorInfo>();

  type Session = { userId: string; stored: StoredAsanaAccount };

  const begin = async (userId: string): Promise<Result<Session>> => {
    const stored = await vault.load(userId);
    if (!stored) return fail('ASANA_NOT_VERIFIED', ASANA_NOT_VERIFIED_MESSAGE);
    if (stored.invalid) return fail('ASANA_TOKEN_INVALID', ASANA_REVERIFY_MESSAGE);
    return ok({ userId, stored });
  };

  /** 토큰이 거절됐으면 표시해 둔다. 결과는 그대로 돌려준다. */
  const watch = async <T>(session: Session, result: Result<T>): Promise<Result<T>> => {
    if (result.ok || result.error.code !== 'ASANA_TOKEN_INVALID') return result;
    // 기다리는 사이 새 토큰으로 다시 인증했으면 그 토큰은 건드리지 않는다.
    const current = await vault.load(session.userId);
    if (current?.token !== session.stored.token) return result;
    await vault.save(session.userId, { ...current, invalid: true });
    floors.clear();
    onChanged();
    return fail('ASANA_TOKEN_INVALID', ASANA_REVERIFY_MESSAGE);
  };

  const floorOf = async (session: Session, floor: AsanaFloorId): Promise<Result<FloorInfo>> => {
    const key = `${session.userId}:${floor}`;
    const known = floors.get(key);
    if (known) return ok(known);
    const loaded = await loadFloor(client, session.stored.token, floor);
    if (loaded.ok) floors.set(key, loaded.data);
    return loaded;
  };

  /** 한 층의 끝나지 않은 예약 전부 */
  const floorBookings = async (session: Session, info: FloorInfo): Promise<Result<AsanaBooking[]>> => {
    const tasks = await client.list({
      token: session.stored.token,
      path: `/projects/${info.projectGid}/tasks`,
      query: { completed_since: 'now', opt_fields: TASK_FIELDS },
    });
    if (!tasks.ok) return tasks;
    const bookings = parseEach(taskSchema, tasks.data).flatMap((task) => {
      const booking = toBooking(task, info, session.stored.userGid);
      return booking ? [booking] : [];
    });
    return ok(bookings.sort(byTime));
  };

  const isPast = (day: string, endMin: number): boolean => Date.parse(toIso(day, endMin)) <= now().getTime();

  /** 반복의 앞날을 내다보는 끝(오늘부터 석 달) */
  const horizon = (): string => repeatHorizon(kstToday(now()));
  /** 받은 반복을 그 회의의 날짜에 맞춘다(요일·몇째·날짜): 화면이 맞춰 보내지만, 어긋난 값이 아사나에 적히지 않게 여기서도 맞춘다. */
  const anchored = (repeat: AsanaRepeat | null, day: string): AsanaRepeat | null => (repeat ? anchorRepeat(repeat, day) : null);

  /** 그 룸이 있는 층과, 그 층의 예약(반복 예정까지 편 것). ignoreGid는 고치는 중인 내 예약: 그 자리는 비어 있는 것으로 본다. */
  const floorPlan = async (
    session: Session,
    slot: { floor: AsanaFloorId; roomGid: string },
    ignoreGid: string | null,
  ): Promise<Result<{ info: FloorInfo; bookings: AsanaBooking[] }>> => {
    const info = await floorOf(session, slot.floor);
    if (!info.ok) return info;
    if (!info.data.rooms.some((room) => room.gid === slot.roomGid)) {
      return fail('VALIDATION', ASANA_ROOM_MISSING_MESSAGE);
    }
    const existing = await floorBookings(session, info.data);
    if (!existing.ok) return existing;
    const bookings = withPlanned(existing.data, kstToday(now()), horizon()).filter((booking) => booking.gid !== ignoreGid);
    return ok({ info: info.data, bookings });
  };

  /**
   * 예약을 넣기 전의 확인: 지난 시간이 아닌지, 룸이 있는지, 다른 회의와 겹치지 않는지.
   * 다른 반복 회의의 「반복 예정」 자리도 차 있는 것으로 본다. repeat가 있으면 그 반복의 앞날(석 달)도 함께 본다.
   */
  const check = async (
    session: Session,
    input: AsanaBookingInput,
    ignoreGid: string | null,
    repeat: AsanaRepeat | null,
  ): Promise<Result<FloorInfo>> => {
    if (isPast(input.day, input.endMin)) return fail('VALIDATION', ASANA_PAST_MESSAGE);
    const plan = await floorPlan(session, input, ignoreGid);
    if (!plan.ok) return plan;
    const later = repeat ? repeatDaysAfter(input.day, repeat, horizon()) : [];
    const clashes = clashesOf(plan.data.bookings, { ...input, days: [input.day, ...later] });
    if (clashes.length === 0) return ok(plan.data.info);
    const firstDay = clashes.some((clash) => clash.day === input.day);
    return fail('ASANA_CONFLICT', firstDay ? ASANA_CONFLICT_MESSAGE : ASANA_REPEAT_CONFLICT_MESSAGE);
  };

  /** 작업에 쓸 값. 프로젝트에 없는 필드는 건드리지 않는다. */
  const taskBody = (info: FloorInfo, input: AsanaBookingInput): Record<string, unknown> => {
    const roomName = info.rooms.find((room) => room.gid === input.roomGid)?.name ?? '';
    const roomOption = roomOptionGid(info, roomName);
    const customFields = {
      ...(info.attendeesFieldGid ? { [info.attendeesFieldGid]: [...new Set(input.attendeeGids)] } : {}),
      ...(info.roomField && roomOption ? { [info.roomField.gid]: roomOption } : {}),
    };
    return {
      name: taskName(input.title, input.startMin, input.endMin),
      start_at: toIso(input.day, input.startMin),
      due_at: toIso(input.day, input.endMin),
      ...(Object.keys(customFields).length > 0 ? { custom_fields: customFields } : {}),
    };
  };

  const parseBooking = (raw: unknown, info: FloorInfo, session: Session): Result<AsanaBooking> => {
    const task = taskSchema.safeParse(raw);
    const booking = task.success ? toBooking(task.data, info, session.stored.userGid) : null;
    if (booking) return ok(booking);
    // 아사나는 받아 줬는데 돌아온 작업을 예약으로 읽지 못했다: 작업은 만들어졌을 수 있다.
    logError('asana', `작업 응답을 예약으로 읽지 못했습니다 (${task.success ? '룸·시간 없음' : '모양이 다름'})`);
    return fail('ASANA_UNAVAILABLE', ASANA_UNAVAILABLE_MESSAGE);
  };

  /** 내가 담당자인 예약 작업을 그 룸에 만든다. */
  const post = async (session: Session, info: FloorInfo, input: AsanaBookingInput): Promise<Result<AsanaBooking>> => {
    const created = await client.request({
      token: session.stored.token,
      method: 'POST',
      path: '/tasks',
      query: { opt_fields: TASK_FIELDS },
      body: {
        ...taskBody(info, input),
        ...(input.repeat ? { recurrence: toRecurrence(anchored(input.repeat, input.day), input.day) } : {}),
        assignee: session.stored.userGid,
        // 아사나는 작업이 어느 워크스페이스의 것인지 따로 적어 주어야 받는다.
        workspace: ASANA_WORKSPACE_GID,
        memberships: [{ project: info.projectGid, section: input.roomGid }],
      },
    });
    return created.ok ? parseBooking(created.data, info, session) : created;
  };

  /** 내가 담당자인 회의실 예약인지 확인하고, 지금 들어 있는 층을 알려 준다. */
  const ownTask = async (session: Session, gid: string): Promise<Result<{ task: AsanaTask; floor: FloorInfo }>> => {
    const raw = await client.request({
      token: session.stored.token,
      method: 'GET',
      path: `/tasks/${gid}`,
      query: { opt_fields: TASK_FIELDS },
    });
    if (!raw.ok) return raw;
    const task = taskSchema.safeParse(raw.data);
    if (!task.success) return fail('ASANA_UNAVAILABLE', ASANA_UNAVAILABLE_MESSAGE);
    if (task.data.assignee?.gid !== session.stored.userGid) return fail('ASANA_FORBIDDEN', ASANA_NOT_MINE_MESSAGE);
    for (const floorId of ASANA_FLOOR_IDS) {
      const info = await floorOf(session, floorId);
      if (!info.ok) return info;
      if (task.data.memberships?.some((entry) => entry.project?.gid === info.data.projectGid)) {
        return ok({ task: task.data, floor: info.data });
      }
    }
    // 회의실 프로젝트의 작업이 아니면 손대지 않는다.
    return fail('ASANA_FORBIDDEN', ASANA_FORBIDDEN_MESSAGE);
  };

  /** 룸이나 층이 바뀌었으면 작업을 옮긴다. */
  const move = async (
    session: Session,
    gid: string,
    from: FloorInfo,
    to: FloorInfo,
    roomGid: string,
  ): Promise<Result<unknown>> => {
    const { token } = session.stored;
    if (from.projectGid === to.projectGid) {
      return client.request({ token, method: 'POST', path: `/sections/${roomGid}/addTask`, body: { task: gid } });
    }
    const added = await client.request({
      token,
      method: 'POST',
      path: `/tasks/${gid}/addProject`,
      body: { project: to.projectGid, section: roomGid },
    });
    if (!added.ok) return added;
    return client.request({
      token,
      method: 'POST',
      path: `/tasks/${gid}/removeProject`,
      body: { project: from.projectGid },
    });
  };

  const withSession = async <T>(userId: string, run: (session: Session) => Promise<Result<T>>): Promise<Result<T>> => {
    const session = await begin(userId);
    if (!session.ok) return session;
    return watch(session.data, await run(session.data));
  };

  return {
    async overview(userId) {
      return { status: toView(await vault.load(userId)).status };
    },
    async userGid(userId) {
      const stored = await vault.load(userId);
      return stored && !stored.invalid ? stored.userGid : null;
    },
    async account(userId) {
      return toView(await vault.load(userId));
    },
    async verify(userId, token) {
      const raw = await client.request({
        token,
        method: 'GET',
        path: '/users/me',
        query: { opt_fields: 'name,email,workspaces.name' },
      });
      // 확인에 실패하면 예전에 저장한 토큰은 그대로 둔다.
      if (!raw.ok) return raw;
      const me = meSchema.safeParse(raw.data);
      if (!me.success) return fail('ASANA_UNAVAILABLE', ASANA_UNAVAILABLE_MESSAGE);
      const workspace = me.data.workspaces.find((entry) => entry.gid === ASANA_WORKSPACE_GID);
      if (!workspace) return fail('ASANA_FORBIDDEN', ASANA_NO_WORKSPACE_MESSAGE);
      const stored: StoredAsanaAccount = {
        token,
        userGid: me.data.gid,
        name: me.data.name,
        email: me.data.email ?? null,
        workspaceName: workspace.name ?? '',
        verifiedAt: now().toISOString(),
        invalid: false,
      };
      if (!(await vault.save(userId, stored))) return fail('INTERNAL', ASANA_SAVE_FAILED_MESSAGE);
      floors.clear();
      onChanged();
      return ok(toView(stored));
    },
    async unlink(userId) {
      // 지울 것이 없으면 이미 해제된 것이다: 알릴 변화도 없다.
      if (!(await vault.load(userId))) return ok(toView(null));
      vault.remove(userId);
      // 보관함은 지우다 실패해도 조용하다: 정말 지워졌는지 다시 읽어 확인한다.
      if (await vault.load(userId)) return fail('INTERNAL', ASANA_UNLINK_FAILED_MESSAGE);
      floors.clear();
      onChanged();
      return ok(toView(null));
    },
    day: (userId, query) =>
      withSession(userId, async (session) => {
        const info = await floorOf(session, query.floor);
        if (!info.ok) return info;
        const bookings = await floorBookings(session, info.data);
        if (!bookings.ok) return bookings;
        return ok({
          floor: query.floor,
          day: query.day,
          rooms: info.data.rooms,
          // 반복 회의의 앞날 회차는 아직 작업이 없다: 「반복 예정」으로 펴서 함께 보여 준다.
          bookings: withPlanned(bookings.data, kstToday(now()), horizon())
            .filter((booking) => booking.day === query.day)
            .sort(byTime),
        });
      }),
    mine: (userId) =>
      withSession(userId, async (session) => {
        const perFloor = await Promise.all(
          ASANA_FLOOR_IDS.map(async (floorId): Promise<Result<AsanaBooking[]>> => {
            const info = await floorOf(session, floorId);
            return info.ok ? floorBookings(session, info.data) : info;
          }),
        );
        const failed = perFloor.find((result) => !result.ok);
        if (failed && !failed.ok) return failed;
        const all = perFloor.flatMap((result) => (result.ok ? result.data : []));
        // 내가 담당자인 예약과, 참석자로 들어 있는 남의 회의. 고치고 지우는 것은 담당자만 한다(ownTask).
        const upcoming = all.filter(
          (booking) => (booking.mine || booking.attending) && !isPast(booking.day, booking.endMin),
        );
        return ok(upcoming.sort(byTime));
      }),
    people: (userId) =>
      withSession(userId, async (session) => {
        const users = await client.list({
          token: session.stored.token,
          path: `/workspaces/${ASANA_WORKSPACE_GID}/users`,
          query: { opt_fields: 'name' },
        });
        if (!users.ok) return users;
        const people = parseEach(meSchema.pick({ gid: true, name: true }), users.data).map(toPerson);
        return ok(people.sort((a, b) => a.name.localeCompare(b.name, 'ko')));
      }),
    create: (userId, input) =>
      withSession(userId, async (session) => {
        const info = await check(session, input, null, anchored(input.repeat ?? null, input.day));
        if (!info.ok) return info;
        return post(session, info.data, input);
      }),
    repeatCheck: (userId, input) =>
      withSession(userId, async (session) => {
        const plan = await floorPlan(session, input, input.ignoreGid);
        if (!plan.ok) return plan;
        const days = [input.day, ...repeatDaysAfter(input.day, anchorRepeat(input.repeat, input.day), horizon())];
        return ok(clashesOf(plan.data.bookings, { ...input, days }));
      }),
    update: (userId, input) =>
      withSession(userId, async (session) => {
        const own = await ownTask(session, input.gid);
        if (!own.ok) return own;
        const current = toBooking(own.data.task, own.data.floor, session.stored.userGid);
        // 반복을 적지 않았으면 걸려 있던 것을 그대로 둔다.
        const repeat = anchored(input.repeat === undefined ? (current?.repeat ?? null) : input.repeat, input.day);
        const moved =
          current?.roomGid !== input.roomGid ||
          current.day !== input.day ||
          current.startMin !== input.startMin ||
          current.endMin !== input.endMin;
        const recurrence = toRecurrence(repeat, input.day);
        const repeatChanged =
          JSON.stringify(recurrence) !== JSON.stringify(toRecurrence(current?.repeat ?? null, current?.day ?? input.day));
        // 자리도 반복도 그대로면(제목·참석자만 고침) 앞날의 회차는 다시 따지지 않는다.
        const info = await check(session, input, input.gid, moved || repeatChanged ? repeat : null);
        if (!info.ok) return info;
        const relocating = own.data.floor.projectGid !== info.data.projectGid || current?.roomGid !== input.roomGid;
        if (relocating) {
          const relocated = await move(session, input.gid, own.data.floor, info.data, input.roomGid);
          if (!relocated.ok) return relocated;
        }
        const updated = await client.request({
          token: session.stored.token,
          method: 'PUT',
          path: `/tasks/${input.gid}`,
          query: { opt_fields: TASK_FIELDS },
          // 반복은 달라졌을 때만 보낸다: 아사나에서 건 반복을 괜히 다시 쓰지 않는다.
          body: { ...taskBody(info.data, input), ...(repeatChanged ? { recurrence } : {}) },
        });
        if (updated.ok) return parseBooking(updated.data, info.data, session);
        // 옮기기만 되고 시간은 못 고쳤으면, 옛 시간으로 새 룸에 남지 않도록 되돌려 놓는다.
        if (relocating && current) await move(session, input.gid, info.data, own.data.floor, current.roomGid);
        return updated;
      }),
    remove: (userId, gid) =>
      withSession(userId, async (session) => {
        const own = await ownTask(session, gid);
        if (!own.ok) return own;
        const removed = await client.request({ token: session.stored.token, method: 'DELETE', path: `/tasks/${gid}` });
        return removed.ok ? ok({ ok: true as const }) : removed;
      }),
    forget(userId) {
      vault.remove(userId);
      floors.clear();
    },
  };
}
