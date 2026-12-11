import { describe, expect, it } from 'vitest';
import {
  AUTOSTART_ARG,
  autostartSupported,
  isAutostartLaunch,
  isAutostartOn,
  loginItemRequest,
  loginItemTarget,
  shouldApplyAutostartDefault,
  shouldWakeOnSecondInstance,
} from './autostart-rules';

const EXE = 'C:\\Program Files\\Deeri\\Deeri.exe';

describe('autostartSupported', () => {
  it('covers Windows and macOS only', () => {
    expect(autostartSupported('win32')).toBe(true);
    expect(autostartSupported('darwin')).toBe(true);
    expect(autostartSupported('linux')).toBe(false);
  });
});

describe('loginItemRequest', () => {
  it('registers the installed executable with the autostart marker on Windows', () => {
    expect(loginItemRequest('win32', EXE, true)).toEqual({ openAtLogin: true, enabled: true, path: EXE, args: [AUTOSTART_ARG] });
  });

  it('removes the same Windows entry when turned off', () => {
    expect(loginItemRequest('win32', EXE, false)).toEqual({ openAtLogin: false, path: EXE, args: [AUTOSTART_ARG] });
  });

  it('only toggles the login item on macOS', () => {
    expect(loginItemRequest('darwin', '/Applications/Deeri.app', true)).toEqual({ openAtLogin: true });
    expect(loginItemRequest('darwin', '/Applications/Deeri.app', false)).toEqual({ openAtLogin: false });
  });

  it('does nothing on Linux', () => {
    expect(loginItemRequest('linux', '/usr/bin/deeri', true)).toBeNull();
  });

  it('queries with the same target it registers', () => {
    expect(loginItemTarget('win32', EXE)).toEqual({ path: EXE, args: [AUTOSTART_ARG] });
    expect(loginItemTarget('darwin', EXE)).toEqual({});
  });
});

describe('isAutostartOn', () => {
  it('follows the OS state', () => {
    expect(isAutostartOn('darwin', { openAtLogin: true })).toBe(true);
    expect(isAutostartOn('darwin', { openAtLogin: false })).toBe(false);
    expect(isAutostartOn('win32', { openAtLogin: true, executableWillLaunchAtLogin: true })).toBe(true);
  });

  it('is off on Windows when the user disabled it in Task Manager', () => {
    expect(isAutostartOn('win32', { openAtLogin: true, executableWillLaunchAtLogin: false })).toBe(false);
  });

  it('is always off where unsupported', () => {
    expect(isAutostartOn('linux', { openAtLogin: true })).toBe(false);
  });
});

describe('shouldApplyAutostartDefault', () => {
  const first = { isPackaged: true, platform: 'win32', defaultApplied: false } as const;

  it('turns it on once, on the first run of an installed build', () => {
    expect(shouldApplyAutostartDefault(first)).toBe(true);
    expect(shouldApplyAutostartDefault({ ...first, platform: 'darwin' })).toBe(true);
  });

  it('never re-enables after the default was applied (the user may have turned it off)', () => {
    expect(shouldApplyAutostartDefault({ ...first, defaultApplied: true })).toBe(false);
  });

  it('never registers the development build', () => {
    expect(shouldApplyAutostartDefault({ ...first, isPackaged: false })).toBe(false);
  });

  it('does nothing on Linux', () => {
    expect(shouldApplyAutostartDefault({ ...first, platform: 'linux' })).toBe(false);
  });
});

describe('quiet launches', () => {
  it('recognises a launch at computer start by the marker or the macOS flag', () => {
    expect(isAutostartLaunch([EXE, AUTOSTART_ARG], null)).toBe(true);
    expect(isAutostartLaunch([EXE], { wasOpenedAtLogin: true })).toBe(true);
    expect(isAutostartLaunch([EXE], { wasOpenedAtLogin: false })).toBe(false);
    expect(isAutostartLaunch([EXE, '--other'], null)).toBe(false);
  });

  it('wakes the pet for a manual second launch but not for an autostart one', () => {
    expect(shouldWakeOnSecondInstance([EXE])).toBe(true);
    expect(shouldWakeOnSecondInstance([EXE, AUTOSTART_ARG])).toBe(false);
  });
});
