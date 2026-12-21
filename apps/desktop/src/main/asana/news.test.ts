import { ASANA_MEETING_LIMITS } from '@deeri/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AsanaBooking, AsanaStatus } from '../../common/asana';
import { fail, ok, type Result } from '../../common/result';
import { ASANA_NEWS_REUSE_MS, createAsanaNews } from './news';

const booking = (gid: string, flags: Partial<Pick<AsanaBooking, 'mine' | 'attending'>> = {}): AsanaBooking => ({
  gid,
  floor: '16',
  roomGid: 'r1',
  roomName: 'COVALT',
  title: `회의 ${gid}`,
  day: '2026-12-16',
  startMin: 600,
  endMin: 660,
  ownerName: '이도윤',
  mine: false,
  attending: true,
  attendees: [],
  repeat: null,
  planned: false,
  createdAt: null,
  ...flags,
});

interface World {
  status: AsanaStatus;
  bookings: Result<readonly AsanaBooking[]>;
  seen: Set<string>;
  now: number;
}

function setup(start: Partial<World> = {}) {
  const world: World = { status: 'verified', bookings: ok([]), seen: new Set(), now: 1_000_000, ...start };
  const mine = vi.fn(async () => world.bookings);
  const sync = vi.fn(async (gids: readonly string[]) => ok({ unseen: gids.filter((gid) => !world.seen.has(gid)) }));
  const markSeen = vi.fn(async (gid: string) => {
    world.seen.add(gid);
    return ok({ ok: true as const });
  });
  const onChanged = vi.fn();
  const news = createAsanaNews({
    status: async () => world.status,
    mine,
    sync,
    markSeen,
    onChanged,
    now: () => world.now,
  });
  return { world, news, mine, sync, markSeen, onChanged };
}

describe('asana news: meetings I newly attend', () => {
  it('sends only other people’s meetings that I attend and returns the unseen ones', async () => {
    const { news, sync } = setup({
      bookings: ok([
        booking('1', { mine: true, attending: false }),
        booking('2'),
        booking('3', { mine: true, attending: true }),
        booking('4'),
      ]),
      seen: new Set(['2']),
    });

    expect(await news.news('u1')).toEqual(ok({ unseen: ['4'] }));
    expect(sync).toHaveBeenCalledWith(['2', '4']);
  });

  it('asks neither Asana nor the server until the account is verified', async () => {
    for (const status of ['none', 'invalid'] as const) {
      const { news, mine, sync } = setup({ status, bookings: ok([booking('2')]) });

      expect(await news.news('u1')).toEqual(ok({ unseen: [] }));
      expect(mine).not.toHaveBeenCalled();
      expect(sync).not.toHaveBeenCalled();
    }
  });

  it('passes on a failure to read Asana without telling the server anything', async () => {
    const { news, sync } = setup({ bookings: fail('NETWORK', '연결할 수 없습니다.') });

    expect(await news.news('u1')).toEqual(fail('NETWORK', '연결할 수 없습니다.'));
    expect(sync).not.toHaveBeenCalled();
  });

  it('passes on a server failure', async () => {
    const { news, sync } = setup({ bookings: ok([booking('2')]) });
    sync.mockResolvedValueOnce(fail('NOT_FOUND', '없는 주소입니다.'));

    expect(await news.news('u1')).toEqual(fail('NOT_FOUND', '없는 주소입니다.'));
  });

  it('sends at most the list limit, the earliest meetings first', async () => {
    const many = Array.from({ length: ASANA_MEETING_LIMITS.listMax + 3 }, (_, index) => booking(String(index)));
    const { news, sync } = setup({ bookings: ok(many) });

    await news.news('u1');

    expect(sync.mock.calls[0]?.[0]).toHaveLength(ASANA_MEETING_LIMITS.listMax);
    expect(sync.mock.calls[0]?.[0][0]).toBe('0');
  });

  it('reuses the list it just read for a short while, then reads Asana again', async () => {
    const { world, news, mine, sync } = setup({ bookings: ok([booking('2')]) });

    await news.news('u1');
    world.now += ASANA_NEWS_REUSE_MS - 1;
    await news.news('u1');
    expect(mine).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledTimes(2);

    world.now += 1;
    await news.news('u1');
    expect(mine).toHaveBeenCalledTimes(2);
  });

  it('does not reuse one person’s list for another', async () => {
    const { news, mine } = setup({ bookings: ok([booking('2')]) });

    await news.news('u1');
    await news.news('u2');

    expect(mine).toHaveBeenCalledTimes(2);
  });

  it('forgets the list when the account changes', async () => {
    const { news, mine } = setup({ bookings: ok([booking('2')]) });

    await news.news('u1');
    news.forget('u1');
    await news.news('u1');

    expect(mine).toHaveBeenCalledTimes(2);
  });

  it('reads Asana once when both windows ask at the same moment', async () => {
    const { news, mine } = setup({ bookings: ok([booking('2')]) });

    const answers = await Promise.all([news.news('u1'), news.news('u1')]);

    expect(mine).toHaveBeenCalledTimes(1);
    expect(answers).toEqual([ok({ unseen: ['2'] }), ok({ unseen: ['2'] })]);
  });

  it('does not keep a list that was being read while the account changed', async () => {
    const { world, news, mine } = setup({ bookings: ok([booking('2')]) });
    let release: (value: Result<readonly AsanaBooking[]>) => void = () => undefined;
    mine.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));

    const late = news.news('u1');
    await Promise.resolve();
    news.forget('u1');
    world.bookings = ok([booking('9')]);
    release(ok([booking('2')]));
    await late;

    expect(await news.news('u1')).toEqual(ok({ unseen: ['9'] }));
    expect(mine).toHaveBeenCalledTimes(2);
  });

  it('marks one meeting seen and tells both windows', async () => {
    const { news, markSeen, onChanged } = setup({ bookings: ok([booking('2'), booking('4')]) });

    expect(await news.seen('u1', '4')).toEqual(ok({ ok: true }));

    expect(markSeen).toHaveBeenCalledWith('4');
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(await news.news('u1')).toEqual(ok({ unseen: ['2'] }));
  });

  it('stays quiet when marking fails', async () => {
    const { news, markSeen, onChanged } = setup();
    markSeen.mockResolvedValueOnce(fail('NETWORK', '연결할 수 없습니다.'));

    expect(await news.seen('u1', '4')).toEqual(fail('NETWORK', '연결할 수 없습니다.'));
    expect(onChanged).not.toHaveBeenCalled();
  });
});
