import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFs, fakeSafeStorage } from './test-fakes';
import { createAsanaTokenVault, type StoredAsanaAccount } from './token-vault';

const DIR = '/userData/asana';
const ACCOUNT: StoredAsanaAccount = {
  token: '2/1203917235288884/1209999999999999:0123456789abcdef',
  userGid: '777',
  name: '홍길동',
  email: 'hong@example.com',
  workspaceName: 'Withnetworks',
  verifiedAt: '2026-12-09T01:00:00.000Z',
  invalid: false,
};

describe('createAsanaTokenVault', () => {
  let stderr: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('has nothing for a user who never registered a token', async () => {
    const vault = createAsanaTokenVault({ safeStorage: fakeSafeStorage(), fs: fakeFs().fs, dir: DIR });

    expect(await vault.load('u1')).toBeNull();
  });

  it('round-trips one account and keeps users apart', async () => {
    const vault = createAsanaTokenVault({ safeStorage: fakeSafeStorage(), fs: fakeFs().fs, dir: DIR });

    expect(await vault.save('u1', ACCOUNT)).toBe(true);

    expect(await vault.load('u1')).toEqual(ACCOUNT);
    expect(await vault.load('u2')).toBeNull();
  });

  it('never writes the token in the clear, nor the user id in the file name', async () => {
    const { fs, files } = fakeFs();
    const vault = createAsanaTokenVault({ safeStorage: fakeSafeStorage(), fs, dir: DIR });

    await vault.save('../u1', ACCOUNT);

    const [[path, data] = ['', Buffer.alloc(0)]] = [...files.entries()];
    expect(files.size).toBe(1);
    expect(data.toString()).not.toContain(ACCOUNT.token);
    expect(path).not.toContain('u1');
    expect(path.replaceAll('\\', '/').startsWith(`${DIR}/asana-`)).toBe(true);
    expect(fs.writeFileSync).toHaveBeenCalledWith(path, expect.anything(), { mode: 0o600 });
  });

  it('stores nothing when OS encryption is unavailable', async () => {
    const { fs, files } = fakeFs();
    const vault = createAsanaTokenVault({ safeStorage: fakeSafeStorage(false), fs, dir: DIR });

    expect(await vault.save('u1', ACCOUNT)).toBe(false);
    expect(files.size).toBe(0);
    expect(await vault.load('u1')).toBeNull();
  });

  it('removes the entry of one user only', async () => {
    const vault = createAsanaTokenVault({ safeStorage: fakeSafeStorage(), fs: fakeFs().fs, dir: DIR });
    await vault.save('u1', ACCOUNT);
    await vault.save('u2', ACCOUNT);

    vault.remove('u1');

    expect(await vault.load('u1')).toBeNull();
    expect(await vault.load('u2')).toEqual(ACCOUNT);
  });

  it('discards a file it cannot decrypt or that has the wrong shape, without logging its content', async () => {
    const { fs, files } = fakeFs();
    const safeStorage = fakeSafeStorage();
    const vault = createAsanaTokenVault({ safeStorage, fs, dir: DIR });
    await vault.save('u1', ACCOUNT);
    const [path = ''] = [...files.keys()];

    files.set(path, Buffer.from('garbage'));
    expect(await vault.load('u1')).toBeNull();
    expect(files.size).toBe(0);

    files.set(path, await safeStorage.encryptStringAsync(JSON.stringify({ token: ACCOUNT.token })));
    expect(await vault.load('u1')).toBeNull();
    expect(files.size).toBe(0);
    for (const call of stderr.mock.calls) expect(String(call[0])).not.toContain(ACCOUNT.token);
  });
});
