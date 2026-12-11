import { describe, expect, it } from 'vitest';
import { browserCandidates, findBrowser, firstExisting, resolveBrowser } from '../src/browser.js';

describe('browserCandidates', () => {
  it('builds Windows paths from the environment, Edge before Chrome', () => {
    const env = {
      ProgramFiles: 'D:\\Program Files',
      'ProgramFiles(x86)': 'D:\\Program Files (x86)',
      LOCALAPPDATA: 'D:\\Users\\me\\AppData\\Local',
    };
    expect(browserCandidates(env, 'win32')).toEqual([
      'D:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'D:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'D:\\Users\\me\\AppData\\Local\\Microsoft\\Edge\\Application\\msedge.exe',
      'D:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'D:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'D:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
    ]);
  });

  it('reads Windows variable names case-insensitively and skips missing or blank ones', () => {
    const env = { PROGRAMFILES: 'E:\\PF', 'programfiles(x86)': ' ', LocalAppData: undefined };
    expect(browserCandidates(env, 'win32')).toEqual([
      'E:\\PF\\Microsoft\\Edge\\Application\\msedge.exe',
      'E:\\PF\\Google\\Chrome\\Application\\chrome.exe',
    ]);
  });

  it('never invents a drive letter when the environment has none', () => {
    expect(browserCandidates({}, 'win32')).toEqual([]);
  });

  it('lists the macOS app bundles, system-wide then per-user', () => {
    expect(browserCandidates({ HOME: '/Users/me' }, 'darwin')).toEqual([
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Users/me/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Users/me/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ]);
    expect(browserCandidates({}, 'darwin')).toHaveLength(2);
  });

  it('lists the usual Linux locations, Edge before Chrome', () => {
    const candidates = browserCandidates({}, 'linux');
    expect(candidates[0]).toBe('/usr/bin/microsoft-edge');
    expect(candidates).toContain('/usr/bin/google-chrome');
    expect(candidates.indexOf('/usr/bin/microsoft-edge-stable')).toBeLessThan(candidates.indexOf('/usr/bin/google-chrome'));
    expect(candidates.every((candidate) => candidate.startsWith('/'))).toBe(true);
  });

  it('knows nothing about other platforms', () => {
    expect(browserCandidates({}, 'freebsd')).toEqual([]);
  });
});

describe('firstExisting / findBrowser / resolveBrowser', () => {
  it('returns the first candidate that exists, in order', () => {
    expect(firstExisting(['a', 'b', 'c'], (file) => file !== 'a')).toBe('b');
    expect(firstExisting(['a', 'b'], () => false)).toBeNull();
    expect(firstExisting([], () => true)).toBeNull();
  });

  it('finds nothing when no candidate exists on disk', () => {
    expect(findBrowser({ ProgramFiles: 'Q:\\definitely\\missing' }, 'win32')).toBeNull();
    expect(findBrowser({}, 'freebsd')).toBeNull();
  });

  it('uses an explicit override when it exists and never falls back when it does not', () => {
    const find = (): string => 'detected.exe';
    expect(resolveBrowser('custom.exe', find, () => true)).toBe('custom.exe');
    expect(resolveBrowser('custom.exe', find, () => false)).toBeNull();
    expect(resolveBrowser(undefined, find, () => false)).toBe('detected.exe');
    expect(resolveBrowser('  ', find, () => false)).toBe('detected.exe');
    expect(resolveBrowser(undefined, () => null)).toBeNull();
  });
});
