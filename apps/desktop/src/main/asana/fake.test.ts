import { describe, expect, it } from 'vitest';
import { ASANA_FLOOR_IDS, asanaBookingUpdateSchema } from '../../common/asana';
import { weekdayOf } from '../../common/asana-repeat';
import { kstToday, shiftDay } from '../../common/asana-time';
import { createFakeAsanaClient, createFakeAsanaVault, FAKE_EXPIRED_TOKEN, FAKE_REJECTED_TOKEN } from './fake';
import { loadFloor, roomOptionGid } from './floors';
import { createAsanaService } from './service';

// 2026-12-14(월) 08:00 한국 시간: 아직 하루의 예약 시간이 시작되지 않았다.
const NOW = new Date('2026-12-13T23:00:00.000Z');
const TODAY = kstToday(NOW);
const USER = 'user-1';

function setup() {
  const now = (): Date => NOW;
  const client = createFakeAsanaClient(now);
  let changes = 0;
  const service = createAsanaService({
    client,
    vault: createFakeAsanaVault(now),
    onChanged: () => {
      changes += 1;
    },
    now,
  });
  return { service, client, changes: () => changes };
}

async function unwrap<T>(pending: Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message: string } }>): Promise<T> {
  const result = await pending;
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.data;
}

describe('fake asana vault', () => {
  it('is verified from the start, so the rooms open without a token', async () => {
    const { service } = setup();

    expect((await service.overview(USER)).status).toBe('verified');
    expect((await service.account(USER)).verified?.name).toBeTruthy();
  });

  it('can be unlinked and verified again with any token', async () => {
    const { service } = setup();

    expect((await unwrap(service.unlink(USER))).status).toBe('none');
    expect((await service.overview(USER)).status).toBe('none');
    expect((await unwrap(service.verify(USER, 'anything'))).status).toBe('verified');
  });
});

describe('fake asana tokens', () => {
  it('refuses the token that stands for a wrong one', async () => {
    const { service } = setup();

    const refused = await service.verify(USER, FAKE_REJECTED_TOKEN);

    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.error.code).toBe('ASANA_TOKEN_INVALID');
    expect((await service.overview(USER)).status).toBe('verified');
  });

  it('accepts the token that stands for an expired one, then locks the rooms on first use', async () => {
    const { service, changes } = setup();
    await unwrap(service.verify(USER, FAKE_EXPIRED_TOKEN));
    const before = changes();

    const day = await service.day(USER, { floor: '16', day: TODAY });

    expect(day.ok).toBe(false);
    expect(!day.ok && day.error.code).toBe('ASANA_TOKEN_INVALID');
    expect((await service.overview(USER)).status).toBe('invalid');
    expect(changes()).toBe(before + 1);
  });

  it('opens the rooms again after verifying with another token', async () => {
    const { service } = setup();
    await unwrap(service.verify(USER, FAKE_EXPIRED_TOKEN));
    await service.day(USER, { floor: '16', day: TODAY });

    await unwrap(service.verify(USER, 'another'));

    expect((await service.day(USER, { floor: '16', day: TODAY })).ok).toBe(true);
  });

  it('keeps one person apart from another', async () => {
    const { service } = setup();
    await unwrap(service.unlink(USER));

    expect((await service.overview('user-2')).status).toBe('verified');
    service.forget('user-2');
    expect((await service.overview('user-2')).status).toBe('none');
    expect((await service.overview(USER)).status).toBe('none');
  });
});

describe('fake asana rooms', () => {
  it('has a room option for every room, so the room field is sent like the real one', async () => {
    const { client } = setup();

    for (const floor of ASANA_FLOOR_IDS) {
      const info = await unwrap(loadFloor(client, 'any', floor));
      const options = info.rooms.map((room) => roomOptionGid(info, room.name));

      expect(info.attendeesFieldGid).toBeTruthy();
      expect(options.every((gid) => gid !== null)).toBe(true);
      expect(new Set(options).size).toBe(info.rooms.length);
    }
  });

  it('refuses a room option that the floor does not have', async () => {
    const { client } = setup();
    const info = await unwrap(loadFloor(client, 'any', '16'));
    const room = info.rooms[0];
    if (!room || !info.roomField) throw new Error('no room field');

    const made = await client.request({
      token: 'any',
      method: 'POST',
      path: '/tasks',
      body: {
        name: '[10:00-11:00] 회의',
        start_at: '2026-12-20T01:00:00.000Z',
        due_at: '2026-12-20T02:00:00.000Z',
        custom_fields: { [info.roomField.gid]: '1' },
        memberships: [{ project: info.projectGid, section: room.gid }],
      },
    });

    expect(made.ok).toBe(false);
  });

  it('answers a request it cannot read as a failed request, not as a missing permission', async () => {
    const { client } = setup();

    const made = await client.request({ token: 'any', method: 'POST', path: '/tasks', body: { memberships: 'nope' } });

    expect(!made.ok && made.error.code).toBe('ASANA_UNAVAILABLE');
  });

  it('has rooms on every floor and leaves out sections that are not rooms', async () => {
    const { service } = setup();

    for (const floor of ASANA_FLOOR_IDS) {
      const view = await unwrap(service.day(USER, { floor, day: TODAY }));

      expect(view.rooms.length).toBeGreaterThanOrEqual(3);
      expect(view.rooms.every((room) => !room.name.startsWith('완료된'))).toBe(true);
    }
  });

  it('starts with a few meetings today, some mine and some of other people', async () => {
    const { service } = setup();
    const view = await unwrap(service.day(USER, { floor: '16', day: TODAY }));

    expect(view.bookings.length).toBeGreaterThanOrEqual(3);
    expect(view.bookings.some((booking) => booking.mine)).toBe(true);
    expect(view.bookings.some((booking) => !booking.mine)).toBe(true);
    expect(view.bookings.some((booking) => booking.attendees.length > 0)).toBe(true);
  });

  it('uses ids that the booking form accepts', async () => {
    // 화면에서 온 입력은 숫자로 된 아사나 id만 통과한다(common/asana.ts). 가짜 id도 그 모양이어야 예약할 수 있다.
    const { service } = setup();
    const people = await unwrap(service.people(USER));

    const views = await Promise.all(ASANA_FLOOR_IDS.map((floor) => unwrap(service.day(USER, { floor, day: TODAY }))));
    const accepted = (gid: string, roomGid: string): boolean =>
      asanaBookingUpdateSchema.safeParse({
        gid,
        floor: '16',
        roomGid,
        day: TODAY,
        startMin: 600,
        endMin: 660,
        title: '회의',
        attendeeGids: people.map((person) => person.gid),
      }).success;

    const rooms = views.flatMap((view) => view.rooms.map((room) => room.gid));
    const bookings = views.flatMap((view) => view.bookings.map((booking) => booking.gid));

    expect(bookings.length).toBeGreaterThan(0);
    expect(rooms.every((roomGid) => accepted('1', roomGid))).toBe(true);
    expect(bookings.every((gid) => accepted(gid, '1'))).toBe(true);
  });

  it('gives a new booking an id the booking form accepts', async () => {
    const { service } = setup();
    const view = await unwrap(service.day(USER, { floor: '17', day: shiftDay(TODAY, 3) }));
    const room = view.rooms[0];
    if (!room) throw new Error('no room');
    const input = { floor: '17' as const, roomGid: room.gid, day: shiftDay(TODAY, 3), startMin: 600, endMin: 660, title: '회의', attendeeGids: [] };

    const made = await unwrap(service.create(USER, input));

    expect(asanaBookingUpdateSchema.safeParse({ ...input, gid: made.gid }).success).toBe(true);
  });

  it('lists people to invite', async () => {
    const { service } = setup();

    expect((await unwrap(service.people(USER))).length).toBeGreaterThanOrEqual(5);
  });
});

describe('fake asana bookings', () => {
  const freeSlot = async (service: ReturnType<typeof setup>['service']) => {
    const view = await unwrap(service.day(USER, { floor: '17', day: shiftDay(TODAY, 3) }));
    const room = view.rooms[0];
    if (!room) throw new Error('no room');
    return { floor: '17' as const, day: shiftDay(TODAY, 3), roomGid: room.gid, view };
  };

  it('keeps a booking I make, with its attendees', async () => {
    const { service } = setup();
    const slot = await freeSlot(service);
    const people = await unwrap(service.people(USER));
    const guest = people[0];
    if (!guest) throw new Error('no people');

    const made = await unwrap(
      service.create(USER, { ...slot, title: '주간 회의', startMin: 600, endMin: 720, attendeeGids: [guest.gid] }),
    );
    const after = await unwrap(service.day(USER, { floor: slot.floor, day: slot.day }));

    expect(made).toMatchObject({ title: '주간 회의', startMin: 600, endMin: 720, mine: true, roomGid: slot.roomGid });
    expect(made.attendees).toEqual([guest]);
    expect(after.bookings.map((booking) => booking.gid)).toContain(made.gid);
    expect((await unwrap(service.mine(USER))).map((booking) => booking.gid)).toContain(made.gid);
  });

  it('refuses a booking that overlaps another one in the same room', async () => {
    const { service } = setup();
    const slot = await freeSlot(service);
    await unwrap(service.create(USER, { ...slot, title: '먼저', startMin: 600, endMin: 720, attendeeGids: [] }));

    const clash = await service.create(USER, { ...slot, title: '나중', startMin: 660, endMin: 780, attendeeGids: [] });

    expect(clash.ok).toBe(false);
    expect(!clash.ok && clash.error.code).toBe('ASANA_CONFLICT');
  });

  it('changes the time of my booking and moves it to another room or floor', async () => {
    const { service } = setup();
    const slot = await freeSlot(service);
    const made = await unwrap(service.create(USER, { ...slot, title: '옮길 회의', startMin: 600, endMin: 720, attendeeGids: [] }));
    const otherRoom = slot.view.rooms[1];
    const upstairs = (await unwrap(service.day(USER, { floor: '18', day: slot.day }))).rooms[0];
    if (!otherRoom || !upstairs) throw new Error('no room');

    const shorter = await unwrap(
      service.update(USER, { ...slot, gid: made.gid, title: '옮길 회의', startMin: 600, endMin: 660, attendeeGids: [] }),
    );
    const moved = await unwrap(
      service.update(USER, { ...slot, gid: made.gid, roomGid: otherRoom.gid, title: '옮길 회의', startMin: 600, endMin: 660, attendeeGids: [] }),
    );
    const lifted = await unwrap(
      service.update(USER, { ...slot, gid: made.gid, floor: '18', roomGid: upstairs.gid, title: '옮길 회의', startMin: 600, endMin: 660, attendeeGids: [] }),
    );

    expect(shorter.endMin).toBe(660);
    expect(moved.roomGid).toBe(otherRoom.gid);
    expect(lifted).toMatchObject({ floor: '18', roomGid: upstairs.gid });
    expect((await unwrap(service.day(USER, { floor: '17', day: slot.day }))).bookings.map((b) => b.gid)).not.toContain(made.gid);
  });

  it('removes my booking but not one that belongs to someone else', async () => {
    const { service } = setup();
    const slot = await freeSlot(service);
    const made = await unwrap(service.create(USER, { ...slot, title: '지울 회의', startMin: 600, endMin: 660, attendeeGids: [] }));
    const theirs = (await unwrap(service.day(USER, { floor: '16', day: TODAY }))).bookings.find((booking) => !booking.mine);
    if (!theirs) throw new Error('no booking of another person');

    await unwrap(service.remove(USER, made.gid));
    const refused = await service.remove(USER, theirs.gid);

    expect((await unwrap(service.day(USER, { floor: slot.floor, day: slot.day }))).bookings.map((b) => b.gid)).not.toContain(made.gid);
    expect(refused.ok).toBe(false);
  });

  it('does not let me change a booking that belongs to someone else', async () => {
    const { service } = setup();
    const view = await unwrap(service.day(USER, { floor: '16', day: TODAY }));
    const theirs = view.bookings.find((booking) => !booking.mine);
    if (!theirs) throw new Error('no booking of another person');

    const refused = await service.update(USER, {
      gid: theirs.gid,
      floor: '16',
      day: shiftDay(TODAY, 3),
      roomGid: theirs.roomGid,
      title: '가로채기',
      startMin: 600,
      endMin: 660,
      attendeeGids: [],
    });

    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.error.code).toBe('ASANA_FORBIDDEN');
  });

  it('changes who attends', async () => {
    const { service } = setup();
    const slot = await freeSlot(service);
    const [first, second] = await unwrap(service.people(USER));
    if (!first || !second) throw new Error('no people');
    const input = { ...slot, title: '참석자 회의', startMin: 600, endMin: 660 };
    const made = await unwrap(service.create(USER, { ...input, attendeeGids: [first.gid] }));

    const changed = await unwrap(service.update(USER, { ...input, gid: made.gid, attendeeGids: [second.gid] }));

    expect(changed.attendees).toEqual([second]);
  });

  it('books a repeat as one task and keeps its later days taken', async () => {
    const { service } = setup();
    const slot = await freeSlot(service);
    const repeat = { type: 'weekly' as const, weekdays: [weekdayOf(slot.day)], every: 1 };
    const input = { floor: slot.floor, roomGid: slot.roomGid, day: slot.day, title: '주간 반복', startMin: 600, endMin: 660, attendeeGids: [] };
    const nextWeek = shiftDay(slot.day, 7);

    const made = await unwrap(service.create(USER, { ...input, repeat }));
    const later = await unwrap(service.day(USER, { floor: slot.floor, day: nextWeek }));
    const squeezed = await service.create(USER, { ...input, day: nextWeek, title: '끼어든 회의' });
    const clashes = await unwrap(
      service.repeatCheck(USER, { floor: slot.floor, roomGid: slot.roomGid, day: slot.day, startMin: 630, endMin: 690, repeat, ignoreGid: null }),
    );
    const own = await unwrap(
      service.repeatCheck(USER, { floor: slot.floor, roomGid: slot.roomGid, day: slot.day, startMin: 630, endMin: 690, repeat, ignoreGid: made.gid }),
    );

    expect(made.repeat).toEqual(repeat);
    expect(later.bookings.filter((booking) => booking.gid === made.gid)).toMatchObject([{ day: nextWeek, planned: true }]);
    expect(!squeezed.ok && squeezed.error.code).toBe('ASANA_CONFLICT');
    expect(clashes.slice(0, 2).map((clash) => clash.day)).toEqual([slot.day, nextWeek]);
    expect(own).toEqual([]);
  });

  it('turns a repeat off', async () => {
    const { service } = setup();
    const slot = await freeSlot(service);
    const input = { floor: slot.floor, roomGid: slot.roomGid, day: slot.day, title: '주간 반복', startMin: 600, endMin: 660, attendeeGids: [] };
    const made = await unwrap(service.create(USER, { ...input, repeat: { type: 'weekly', weekdays: [weekdayOf(slot.day)], every: 1 } }));

    const off = await unwrap(service.update(USER, { ...input, gid: made.gid, repeat: null }));
    const later = await unwrap(service.day(USER, { floor: slot.floor, day: shiftDay(slot.day, 7) }));

    expect(off.repeat).toBeNull();
    expect(later.bookings.filter((booking) => booking.gid === made.gid)).toEqual([]);
  });

  it('keeps each fake client to itself', async () => {
    const first = setup();
    const second = setup();
    const slot = await freeSlot(first.service);
    await unwrap(first.service.create(USER, { ...slot, title: '혼자만', startMin: 600, endMin: 660, attendeeGids: [] }));

    const other = await unwrap(second.service.day(USER, { floor: slot.floor, day: slot.day }));

    expect(other.bookings.some((booking) => booking.title === '혼자만')).toBe(false);
  });
});
