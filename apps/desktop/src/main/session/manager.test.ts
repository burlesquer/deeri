import type { SessionResult, UserDto } from '@deeri/shared';
import { describe, expect, it, vi } from 'vitest';
import { fail, networkFailure, ok, type Result } from '../../common/result';
import { createSessionManager } from './manager';
import type { TokenStore } from './store';
import { createVerificationVault } from './verification-vault';

const USER: UserDto = {
  id: 'u1',
  loginId: 'deekee',
  nickname: '디키',
  name: '홍길동',
  slackId: 'U012AB3CD',
  character: { body: 0, hat: 0, face: 0, neck: 0 },
  team: null,
  pendingJoin: null,
  operator: false,
};

function memoryTokenStore(initial: string | null = null): TokenStore {
  let token = initial;
  return {
    load: async () => token,
    get: () => token,
    set: async (next) => {
      token = next;
    },
    clear: () => {
      token = null;
    },
  };
}

function setup(token: string | null, meResults: Result<UserDto>[] = [ok(USER)]) {
  const tokenStore = memoryTokenStore(token);
  const onChange = vi.fn();
  const queue = [...meResults];
  const me = vi.fn(async (): Promise<Result<UserDto>> => queue.shift() ?? ok(USER));
  const logout = vi.fn(async (): Promise<Result<{ ok: true }>> => networkFailure());
  const vault = createVerificationVault();
  const session = createSessionManager({ endpoints: { me, logout }, tokenStore, vault, onChange });
  return { session, tokenStore, vault, onChange, me, logout };
}

const OTHER_USER: UserDto = { ...USER, id: 'u2', loginId: 'someone_else' };

function holdBothTokens(vault: ReturnType<typeof createVerificationVault>): void {
  vault.put('signup', 'signup-token', 900);
  vault.put('reset', 'reset-token', 900);
}

describe('createSessionManager and the verification vault', () => {
  it('forgets the session on this device without calling the server (account deleted)', () => {
    const { session, tokenStore, vault, onChange, logout } = setup('token');
    session.setUser(USER);
    vault.put('reset', 'vt', 900);

    session.forget();

    expect(session.getUser()).toBeNull();
    expect(tokenStore.get()).toBeNull();
    expect(vault.get('reset')).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(logout).not.toHaveBeenCalled();
  });

  it('empties the vault on logout even when the server is unreachable', async () => {
    const { session, vault } = setup('token');
    await session.restore();
    holdBothTokens(vault);

    await session.logout();

    expect(vault.get('signup')).toBeNull();
    expect(vault.get('reset')).toBeNull();
  });

  it('empties the vault on logout when nobody was logged in', async () => {
    const { session, vault } = setup(null);
    holdBothTokens(vault);

    await session.logout();

    expect(vault.get('signup')).toBeNull();
    expect(vault.get('reset')).toBeNull();
  });

  it('empties the vault when the server rejects the session', async () => {
    const { session, vault } = setup('token');
    await session.restore();
    holdBothTokens(vault);

    await session.guard(async () => fail('UNAUTHORIZED', '로그인이 필요합니다.'));

    expect(vault.get('signup')).toBeNull();
    expect(vault.get('reset')).toBeNull();
  });

  it('empties the vault when a different user logs in', async () => {
    const { session, vault } = setup('token');
    await session.restore();
    holdBothTokens(vault);

    session.establish({ token: 'token-2', user: OTHER_USER });

    expect(vault.get('signup')).toBeNull();
    expect(vault.get('reset')).toBeNull();
  });

  it('empties the vault when someone logs in from the logged-out state', () => {
    const { session, vault } = setup(null);
    holdBothTokens(vault);

    session.establish({ token: 'token', user: USER });

    expect(vault.get('reset')).toBeNull();
  });

  it('keeps the vault when the same user is refreshed', async () => {
    const { session, vault } = setup('token');
    await session.restore();
    holdBothTokens(vault);

    session.setUser({ ...USER, character: { body: 1, hat: 0, face: 0, neck: 0 } });

    expect(vault.get('reset')).toBe('reset-token');
  });
});

describe('createSessionManager', () => {
  it('stays logged out without calling the server when there is no token', async () => {
    const { session, me } = setup(null);

    expect(await session.restore()).toBeNull();
    expect(me).not.toHaveBeenCalled();
  });

  it('restores the user from a saved token and broadcasts it', async () => {
    const { session, onChange } = setup('token');

    expect(await session.restore()).toEqual(USER);
    expect(onChange).toHaveBeenCalledWith(USER);
  });

  it('keeps the token when the server is unreachable so a later restore can succeed', async () => {
    const { session, tokenStore } = setup('token', [networkFailure(), ok(USER)]);

    expect(await session.restore()).toBeNull();
    expect(tokenStore.get()).toBe('token');

    expect(await session.restore()).toEqual(USER);
  });

  it('drops the token when the server rejects it', async () => {
    const { session, tokenStore, onChange } = setup('expired', [fail('UNAUTHORIZED', '로그인이 필요합니다.')]);

    expect(await session.restore()).toBeNull();
    expect(tokenStore.get()).toBeNull();
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('stores the token and returns only the user on establish', () => {
    const { session, tokenStore, onChange } = setup(null);
    const result: SessionResult = { token: 'fresh', user: USER };

    expect(session.establish(result)).toEqual(USER);
    expect(tokenStore.get()).toBe('fresh');
    expect(onChange).toHaveBeenCalledWith(USER);
  });

  it('logs out locally even if the server call fails', async () => {
    const { session, tokenStore, logout, onChange } = setup('token');
    await session.restore();

    await session.logout();

    expect(logout).toHaveBeenCalledOnce();
    expect(tokenStore.get()).toBeNull();
    expect(session.getUser()).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('does not let a late 401 for an old token log out a newer session', async () => {
    const { session, tokenStore } = setup('stale');

    const result = await session.guard(async () => {
      session.establish({ token: 'fresh', user: USER });
      return fail('UNAUTHORIZED', '로그인이 필요합니다.');
    });

    expect(result.ok).toBe(false);
    expect(tokenStore.get()).toBe('fresh');
    expect(session.getUser()).toEqual(USER);
  });

  it('ignores a user update that arrives after logout', async () => {
    const { session, onChange } = setup('token');
    await session.restore();
    await session.logout();
    onChange.mockClear();

    session.setUser(USER);

    expect(session.getUser()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clears the session when a guarded call comes back UNAUTHORIZED', async () => {
    const { session, tokenStore } = setup('token');
    await session.restore();

    const result = await session.guard(async () => fail('UNAUTHORIZED', '로그인이 필요합니다.'));

    expect(result.ok).toBe(false);
    expect(tokenStore.get()).toBeNull();
    expect(session.getUser()).toBeNull();
  });
});

describe('createVerificationVault', () => {
  it('returns a token until it expires', () => {
    let now = 1_000;
    const vault = createVerificationVault(() => now);

    vault.put('signup', 'vt', 600);
    expect(vault.get('signup')).toBe('vt');
    expect(vault.get('reset')).toBeNull();

    now += 600_000;
    expect(vault.get('signup')).toBeNull();
  });

  it('forgets a cleared token', () => {
    const vault = createVerificationVault();
    vault.put('reset', 'vt', 600);

    vault.clear('reset');

    expect(vault.get('reset')).toBeNull();
  });

  it('forgets every token on clearAll', () => {
    const vault = createVerificationVault();
    vault.put('signup', 'a', 600);
    vault.put('reset', 'b', 600);

    vault.clearAll();

    expect(vault.get('signup')).toBeNull();
    expect(vault.get('reset')).toBeNull();
  });
});
