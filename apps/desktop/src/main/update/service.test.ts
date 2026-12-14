import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type { AppUpdateState } from '../../common/app-update';
import { createAppUpdate, INSTALL_TIMEOUT_MS, type UpdaterLike } from './service';

const FEED = 'https://releases.example.com/';

class FakeUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  checkForUpdates = vi.fn(async () => null);
  downloadUpdate = vi.fn(async () => []);
  quitAndInstall = vi.fn();
}

function setup(options: { platform?: NodeJS.Platform; enabled?: boolean } = {}) {
  const updater = new FakeUpdater();
  const changes: AppUpdateState[] = [];
  const onAvailable = vi.fn();
  const openExternal = vi.fn(async () => undefined);
  const service = createAppUpdate({
    updater,
    platform: options.platform ?? 'win32',
    enabled: options.enabled ?? true,
    currentVersion: '0.1.0',
    feedUrl: FEED,
    openExternal,
    onChange: (state) => changes.push(state),
    onAvailable,
    log: () => undefined,
  });
  return { updater, service, changes, onAvailable, openExternal };
}

const info = (version = '0.2.0') => ({
  version,
  releaseNotes: '- 고침',
  files: [{ url: `Deeri-${version}-universal.dmg` }, { url: `Deeri-Setup-${version}.exe` }],
});

describe('createAppUpdate', () => {
  it('never downloads or installs on its own', () => {
    const { updater } = setup();

    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });

  it('starts with nothing to update', () => {
    expect(setup().service.state()).toEqual({
      currentVersion: '0.1.0',
      phase: 'none',
      version: null,
      notes: null,
      currentNotes: null,
      history: [],
      mode: 'auto',
      percent: null,
      checkable: true,
      check: 'idle',
    });
  });

  it('carries the notes of the installed version through every state', () => {
    const changes: AppUpdateState[] = [];
    const updater = new FakeUpdater();
    const service = createAppUpdate({
      updater,
      platform: 'win32',
      enabled: true,
      currentVersion: '0.1.0',
      currentNotes: '- 달력에 쉬는 날 표시',
      feedUrl: FEED,
      openExternal: async () => undefined,
      onChange: (state) => changes.push(state),
      onAvailable: () => undefined,
      log: () => undefined,
    });

    expect(service.state().currentNotes).toBe('- 달력에 쉬는 날 표시');
    updater.emit('update-available', info());
    expect(changes.at(-1)).toMatchObject({ phase: 'available', notes: expect.any(String), currentNotes: '- 달력에 쉬는 날 표시' });
  });

  it('does not ask the release site in a development run', async () => {
    const { updater, service } = setup({ enabled: false });

    await service.check();

    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(service.state().checkable).toBe(false);
  });

  it('announces a new version once, with its notes', () => {
    const { updater, service, onAvailable, changes } = setup();

    updater.emit('update-available', info());
    updater.emit('update-available', info());

    expect(service.state()).toMatchObject({ phase: 'available', version: '0.2.0', notes: '- 고침' });
    expect(onAvailable).toHaveBeenCalledTimes(1);
    expect(changes.at(-1)?.phase).toBe('available');
  });

  it('announces again when an even newer version appears', () => {
    const { updater, onAvailable } = setup();

    updater.emit('update-available', info('0.2.0'));
    updater.emit('update-available', info('0.3.0'));

    expect(onAvailable).toHaveBeenCalledTimes(2);
  });

  it('survives a failed check', async () => {
    const { updater, service } = setup();
    updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'));

    await expect(service.check()).resolves.toBeUndefined();
    updater.emit('error', new Error('offline'));

    expect(service.state().phase).toBe('none');
  });

  it('tells the user the result of a check they asked for', async () => {
    const { updater, service } = setup();
    updater.checkForUpdates.mockImplementationOnce(async () => {
      expect(service.state().check).toBe('checking');
      updater.emit('update-not-available');
      return null;
    });
    await service.check(true);
    expect(service.state().check).toBe('latest');

    updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
    await service.check(true);
    expect(service.state().check).toBe('failed');

    updater.checkForUpdates.mockImplementationOnce(async () => {
      updater.emit('update-available', info('0.2.0'));
      return null;
    });
    await service.check(true);
    expect(service.state()).toMatchObject({ phase: 'available', check: 'idle' });
  });

  it('keeps quiet about the checks the app makes on its own', async () => {
    const { updater, service } = setup();
    updater.checkForUpdates.mockImplementationOnce(async () => {
      updater.emit('update-not-available');
      return null;
    });
    await service.check();
    expect(service.state().check).toBe('idle');

    updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
    await service.check();
    expect(service.state().check).toBe('idle');
  });

  it('on Windows downloads, reports progress, then installs and restarts', async () => {
    const { updater, service } = setup();
    updater.emit('update-available', info());

    await service.start();
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(service.state()).toMatchObject({ phase: 'downloading', percent: 0 });

    updater.emit('download-progress', { percent: 41.6 });
    expect(service.state().percent).toBe(41);

    updater.emit('update-downloaded', info());
    expect(service.state().phase).toBe('installing');
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
  });

  it('ignores a second click while downloading', async () => {
    const { updater, service } = setup();
    updater.emit('update-available', info());

    await service.start();
    await service.start();

    expect(updater.downloadUpdate).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is no update to start', async () => {
    const { updater, service, openExternal } = setup();

    await service.start();

    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('reports a failed download and lets the user try again', async () => {
    const { updater, service } = setup();
    updater.emit('update-available', info());
    updater.downloadUpdate.mockRejectedValueOnce(new Error('disk full'));

    await service.start();
    expect(service.state()).toMatchObject({ phase: 'failed', version: '0.2.0', percent: null });

    await service.start();
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(2);
    expect(service.state().phase).toBe('downloading');
  });

  it('treats an updater error during the download as a failure', async () => {
    const { updater, service } = setup();
    updater.emit('update-available', info());
    await service.start();

    updater.emit('error', new Error('checksum mismatch'));

    expect(service.state().phase).toBe('failed');
  });

  it('keeps a known update when a later check fails or finds nothing new mid-download', async () => {
    const { updater, service } = setup();
    updater.emit('update-available', info());
    await service.start();

    updater.emit('update-not-available', {});

    expect(service.state().phase).toBe('downloading');
  });

  it('where it cannot install by itself, opens the installer download instead', async () => {
    const { updater, service, openExternal } = setup({ platform: 'linux' });
    updater.emit('update-available', info());
    expect(service.state().mode).toBe('manual');

    await service.start();

    expect(openExternal).toHaveBeenCalledWith('https://releases.example.com/Deeri-0.2.0-universal.dmg');
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    expect(service.state().phase).toBe('available');
  });

  it('fails visibly when the release has no installer to hand over', async () => {
    const { updater, service, openExternal } = setup({ platform: 'linux' });
    updater.emit('update-available', { version: '0.2.0', releaseNotes: null, files: [] });

    await service.start();

    expect(openExternal).not.toHaveBeenCalled();
    expect(service.state().phase).toBe('failed');
  });

  it('gives the user a way out when the install never restarts the app', async () => {
    vi.useFakeTimers();
    try {
      const { updater, service } = setup();
      updater.emit('update-available', info());
      await service.start();
      updater.emit('update-downloaded', info());
      expect(service.state().phase).toBe('installing');

      vi.advanceTimersByTime(INSTALL_TIMEOUT_MS);

      expect(service.state().phase).toBe('failed');
      await service.start();
      expect(updater.downloadUpdate).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
