import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareLoginProfile } from './browser';

describe('prepareLoginProfile', () => {
  let root: string;
  let profile: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'deeri-profile-'));
    profile = join(root, 'profile-a');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const leaveOldLogin = (): string => {
    mkdirSync(join(profile, 'Default'), { recursive: true });
    const file = join(profile, 'Default', 'Cookies');
    writeFileSync(file, 'old');
    return file;
  };

  it('macOS에서 표시가 없는 예전 프로필은 지우고 새로 만든다', () => {
    const old = leaveOldLogin();
    prepareLoginProfile(profile, 'darwin');
    expect(existsSync(old)).toBe(false);
    expect(existsSync(profile)).toBe(true);
  });

  it('한 번 새로 만든 프로필은 다음에 지우지 않는다', () => {
    prepareLoginProfile(profile, 'darwin');
    const kept = leaveOldLogin();
    prepareLoginProfile(profile, 'darwin');
    expect(existsSync(kept)).toBe(true);
  });

  it('Windows에서는 있던 프로필을 그대로 둔다', () => {
    const kept = leaveOldLogin();
    prepareLoginProfile(profile, 'win32');
    expect(existsSync(kept)).toBe(true);
  });
});
