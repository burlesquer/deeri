import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutostart, type AutostartApp, type SettingsFileSystem } from './autostart';
import { AUTOSTART_ARG } from './autostart-rules';

const EXE = 'C:\\Program Files\\Deeri\\Deeri.exe';
const SETTINGS = '/userData/settings.json';

function fakeApp(isPackaged: boolean) {
  const state = { openAtLogin: false };
  const app = {
    isPackaged,
    getLoginItemSettings: vi.fn(() => ({ openAtLogin: state.openAtLogin, executableWillLaunchAtLogin: state.openAtLogin })),
    setLoginItemSettings: vi.fn((settings: { openAtLogin: boolean }) => {
      state.openAtLogin = settings.openAtLogin;
    }),
  } satisfies AutostartApp;
  return app;
}

function fakeFs(writable = true) {
  const files = new Map<string, string>();
  const fs: SettingsFileSystem = {
    existsSync: (path) => files.has(path),
    readFileSync: (path) => files.get(path) ?? '',
    writeFileSync: (path, data) => {
      if (!writable) throw new Error('EACCES');
      files.set(path, data);
    },
  };
  return { fs, files };
}

const create = (app: AutostartApp, fs: SettingsFileSystem, platform: NodeJS.Platform = 'win32', argv: string[] = [EXE]) =>
  createAutostart({ app, fs, settingsPath: SETTINGS, platform, execPath: EXE, argv });

describe('createAutostart', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('turns itself on once on the first run of an installed build', () => {
    const app = fakeApp(true);
    const { fs } = fakeFs();

    create(app, fs).applyDefault();

    expect(app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true, enabled: true, path: EXE, args: [AUTOSTART_ARG] });
    expect(create(app, fs).isEnabled()).toBe(true);
  });

  it('does not re-enable on a later run after the user turned it off', () => {
    const app = fakeApp(true);
    const { fs } = fakeFs();
    const first = create(app, fs);
    first.applyDefault();
    first.setEnabled(false);

    const later = create(app, fs);
    later.applyDefault();

    expect(later.isEnabled()).toBe(false);
    expect(app.setLoginItemSettings).toHaveBeenCalledTimes(2);
  });

  it('never registers or reads anything in development', () => {
    const app = fakeApp(false);
    const autostart = create(app, fakeFs().fs);

    autostart.applyDefault();
    autostart.setEnabled(true);

    expect(autostart.available).toBe(false);
    expect(autostart.isEnabled()).toBe(false);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
    expect(app.getLoginItemSettings).not.toHaveBeenCalled();
  });

  it('is unavailable on Linux', () => {
    const app = fakeApp(true);
    const autostart = create(app, fakeFs().fs, 'linux');

    autostart.applyDefault();

    expect(autostart.available).toBe(false);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });

  it('does not enable when it cannot remember that the default was applied', () => {
    const app = fakeApp(true);

    create(app, fakeFs(false).fs).applyDefault();

    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });

  it('reads the real OS state each time and toggles it', () => {
    const app = fakeApp(true);
    const autostart = create(app, fakeFs().fs);

    expect(autostart.isEnabled()).toBe(false);
    autostart.setEnabled(true);
    expect(autostart.isEnabled()).toBe(true);
    expect(app.getLoginItemSettings).toHaveBeenLastCalledWith({ path: EXE, args: [AUTOSTART_ARG] });
  });

  it('knows when this launch came from the computer starting', () => {
    expect(create(fakeApp(true), fakeFs().fs, 'win32', [EXE, AUTOSTART_ARG]).launchedAtLogin).toBe(true);
    expect(create(fakeApp(true), fakeFs().fs).launchedAtLogin).toBe(false);
  });
});
