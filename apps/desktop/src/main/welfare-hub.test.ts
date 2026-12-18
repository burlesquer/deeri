import type { UserDto, WelfareOverviewDto } from '@deeri/shared';
import { describe, expect, it, vi } from 'vitest';
import { fail, ok, type Result } from '../common/result';
import { createWelfareHub } from './welfare-hub';

const user = (teamId: string | null, id = 'u1'): UserDto => ({
  id,
  loginId: 'deekee',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  team: teamId ? { id: teamId, department: '보안연구소', name: '디자인팀', code: 'ABC234', role: 'member', welfareManager: false, assetManager: false, parkingManager: false, weeklyReportManager: false } : null,
  pendingJoin: null,
  operator: false,
});

const OVERVIEW: WelfareOverviewDto = {
  accountStatus: 'verified',
  isManager: false,
  balanceReady: true,
  badges: { account: false, transactions: false, capture: false, members: false },
  captureMonth: null,
};

describe('welfare hub', () => {
  it('never asks the server for a team-less user', async () => {
    const fetchOverview = vi.fn(async () => ok(OVERVIEW));
    const hub = createWelfareHub({ fetchOverview, broadcast: vi.fn() });

    expect(await hub.overviewFor(user(null))).toBeNull();
    expect(fetchOverview).not.toHaveBeenCalled();
  });

  it('fetches once and then answers from memory', async () => {
    const fetchOverview = vi.fn(async () => ok(OVERVIEW));
    const hub = createWelfareHub({ fetchOverview, broadcast: vi.fn() });

    expect(await hub.overviewFor(user('t1'))).toEqual(OVERVIEW);
    expect(await hub.overviewFor(user('t1'))).toEqual(OVERVIEW);
    expect(fetchOverview).toHaveBeenCalledTimes(1);
  });

  it('uses an overview it was told to remember', async () => {
    const fetchOverview = vi.fn(async () => ok(OVERVIEW));
    const hub = createWelfareHub({ fetchOverview, broadcast: vi.fn() });
    const remembered = { ...OVERVIEW, isManager: true };

    hub.remember(user('t1'), remembered);

    expect(await hub.overviewFor(user('t1'))).toEqual(remembered);
    expect(fetchOverview).not.toHaveBeenCalled();
  });

  it('does not reuse the overview of another user or another team', async () => {
    const fetchOverview = vi.fn(async () => ok(OVERVIEW));
    const hub = createWelfareHub({ fetchOverview, broadcast: vi.fn() });
    hub.remember(user('t1'), { ...OVERVIEW, isManager: true });

    await hub.overviewFor(user('t2'));
    await hub.overviewFor(user('t2', 'u2'));

    expect(fetchOverview).toHaveBeenCalledTimes(2);
  });

  it('answers null, and remembers nothing, when the server cannot be reached', async () => {
    const fetchOverview = vi
      .fn<() => Promise<Result<WelfareOverviewDto>>>()
      .mockResolvedValueOnce(fail('NETWORK', '연결 실패'))
      .mockResolvedValueOnce(ok(OVERVIEW));
    const hub = createWelfareHub({ fetchOverview, broadcast: vi.fn() });

    expect(await hub.overviewFor(user('t1'))).toBeNull();
    expect(await hub.overviewFor(user('t1'))).toEqual(OVERVIEW);
  });

  it('forgets and broadcasts when something changed', async () => {
    const fetchOverview = vi.fn(async () => ok(OVERVIEW));
    const broadcast = vi.fn();
    const hub = createWelfareHub({ fetchOverview, broadcast });
    await hub.overviewFor(user('t1'));

    hub.changed();
    await hub.overviewFor(user('t1'));

    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(fetchOverview).toHaveBeenCalledTimes(2);
  });
});
