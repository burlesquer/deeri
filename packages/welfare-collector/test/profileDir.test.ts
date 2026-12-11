import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createProfileDir,
  PROFILE_PREFIX,
  removeProfileDir,
  sweepProfileDirs,
} from '../src/drivers/wooricard/profileDir.js';

describe('profile directories', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'wc-profile-test-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('creates a fresh, empty directory under the root each time', async () => {
    const first = await createProfileDir(root);
    const second = await createProfileDir(root);
    expect(first).not.toBe(second);
    expect(path.dirname(first)).toBe(root);
    expect(path.basename(first).startsWith(PROFILE_PREFIX)).toBe(true);
    expect(await readdir(first)).toEqual([]);
  });

  it('creates the root when it does not exist yet', async () => {
    const nested = path.join(root, 'a', 'b');
    expect(existsSync(await createProfileDir(nested))).toBe(true);
  });

  it('removes a profile with everything in it', async () => {
    const dir = await createProfileDir(root);
    await mkdir(path.join(dir, 'Default'));
    await writeFile(path.join(dir, 'Default', 'Cookies'), 'session');
    expect(await removeProfileDir(dir)).toBe(true);
    expect(existsSync(dir)).toBe(false);
    expect(await removeProfileDir(dir)).toBe(true);
  });

  it('sweeps leftovers from crashed runs but leaves everything else alone', async () => {
    const stale = await createProfileDir(root);
    await writeFile(path.join(stale, 'Cookies'), 'session');
    await createProfileDir(root);
    await mkdir(path.join(root, 'keep-me'));
    await writeFile(path.join(root, `${PROFILE_PREFIX}file.txt`), 'not a directory');

    expect(await sweepProfileDirs(root)).toBe(2);
    expect((await readdir(root)).sort()).toEqual([`${PROFILE_PREFIX}file.txt`, 'keep-me']);
  });

  it('sweeping a root that does not exist is not an error', async () => {
    expect(await sweepProfileDirs(path.join(root, 'missing'))).toBe(0);
  });
});
