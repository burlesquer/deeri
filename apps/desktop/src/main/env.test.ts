import { describe, expect, it } from 'vitest';
import { join, resolve } from 'node:path';
import {
  checkReleaseApiUrl,
  DEFAULT_API_URL,
  resolveApiBaseUrl,
  resolveAsanaDriver,
  resolveUserDataDir,
  resolveWelfareDriver,
} from './env';

describe('resolveApiBaseUrl', () => {
  it('uses the default loopback address when nothing is configured', () => {
    expect(resolveApiBaseUrl(undefined)).toEqual({ baseUrl: DEFAULT_API_URL, problem: null });
    expect(resolveApiBaseUrl('')).toEqual({ baseUrl: DEFAULT_API_URL, problem: null });
  });

  it.each([
    ['http://127.0.0.1:8799', 'http://127.0.0.1:8799'],
    ['http://localhost:8787/', 'http://localhost:8787'],
    ['http://[::1]:8787', 'http://[::1]:8787'],
    ['http://LOCALHOST:8787/api/', 'http://localhost:8787/api'],
  ])('accepts plain http for the loopback host %s', (raw, expected) => {
    expect(resolveApiBaseUrl(raw)).toEqual({ baseUrl: expected, problem: null });
  });

  it.each([
    ['https://deeri.example.com', 'https://deeri.example.com'],
    ['https://10.0.0.5:8443/api/', 'https://10.0.0.5:8443/api'],
  ])('accepts https for any host: %s', (raw, expected) => {
    expect(resolveApiBaseUrl(raw)).toEqual({ baseUrl: expected, problem: null });
  });

  it.each([
    'http://deeri.example.com',
    'http://10.0.0.5:8787',
    'http://192.168.0.10:8787',
    'http://127.0.0.1.example.com:8787',
    'http://localhost.example.com',
    'http://0.0.0.0:8787',
  ])('refuses plain http for the non-loopback host %s', (raw) => {
    expect(resolveApiBaseUrl(raw)).toEqual({ baseUrl: null, problem: 'insecure' });
  });

  it.each(['not a url', 'ftp://127.0.0.1', 'file:///c:/x', 'javascript:alert(1)'])(
    'falls back to the default for the non-http(s) value %s',
    (raw) => {
      expect(resolveApiBaseUrl(raw)).toEqual({ baseUrl: DEFAULT_API_URL, problem: 'invalid' });
    },
  );
});

describe('resolveApiBaseUrl with an address built into the app', () => {
  const builtIn = 'https://deeri.example.com/';

  it('uses the built-in address when nothing is configured', () => {
    expect(resolveApiBaseUrl(undefined, { builtIn })).toEqual({
      baseUrl: 'https://deeri.example.com',
      problem: null,
    });
  });

  it('lets a development run point somewhere else', () => {
    expect(resolveApiBaseUrl('http://127.0.0.1:8788', { builtIn, isPackaged: false })).toEqual({
      baseUrl: 'http://127.0.0.1:8788',
      problem: null,
    });
  });

  it('ignores DEERI_API_URL in the installed app', () => {
    expect(resolveApiBaseUrl('https://elsewhere.example.com', { builtIn, isPackaged: true })).toEqual({
      baseUrl: 'https://deeri.example.com',
      problem: 'refused',
    });
    expect(resolveApiBaseUrl('http://127.0.0.1:8788', { isPackaged: true })).toEqual({
      baseUrl: DEFAULT_API_URL,
      problem: 'refused',
    });
  });

  it('falls back to the built-in address when DEERI_API_URL is not a URL', () => {
    expect(resolveApiBaseUrl('not a url', { builtIn })).toEqual({
      baseUrl: 'https://deeri.example.com',
      problem: 'invalid',
    });
  });

  it('never sends requests to an insecure built-in address', () => {
    expect(resolveApiBaseUrl(undefined, { builtIn: 'http://10.0.0.5:8787' })).toEqual({
      baseUrl: null,
      problem: 'insecure',
    });
  });

  it('treats a blank built-in address as not set', () => {
    expect(resolveApiBaseUrl(undefined, { builtIn: '  ' })).toEqual({ baseUrl: DEFAULT_API_URL, problem: null });
  });
});

describe('checkReleaseApiUrl', () => {
  it('accepts an https address', () => {
    expect(checkReleaseApiUrl('https://3-35-1-2.sslip.io')).toBeNull();
  });

  it.each([undefined, '', '  '])('requires an address: %j', (raw) => {
    expect(checkReleaseApiUrl(raw)).toMatch(/MAIN_VITE_DEERI_API_URL/);
  });

  it.each(['http://127.0.0.1:8787', 'http://localhost:8787', 'https://localhost', 'https://127.0.0.1:8443', 'https://0.0.0.0'])(
    'refuses an address on the build computer itself: %s',
    (raw) => {
      expect(checkReleaseApiUrl(raw)).toMatch(/MAIN_VITE_DEERI_API_URL/);
    },
  );

  it.each(['http://deeri.example.com', 'ftp://deeri.example.com', 'deeri.example.com'])(
    'refuses a non-https address: %s',
    (raw) => {
      expect(checkReleaseApiUrl(raw)).toMatch(/https/);
    },
  );
});

describe('resolveWelfareDriver', () => {
  it('uses the real collector by default', () => {
    expect(resolveWelfareDriver(undefined, false)).toEqual({ driver: 'wooricard', problem: null });
    expect(resolveWelfareDriver('', true)).toEqual({ driver: 'wooricard', problem: null });
    expect(resolveWelfareDriver('wooricard', true)).toEqual({ driver: 'wooricard', problem: null });
  });

  it('allows the fake driver in development only', () => {
    expect(resolveWelfareDriver('fake', false)).toEqual({ driver: 'fake', problem: null });
    expect(resolveWelfareDriver('fake', true)).toEqual({ driver: 'wooricard', problem: 'refused' });
  });

  it('falls back to the real collector for an unknown value', () => {
    expect(resolveWelfareDriver('FAKE', false)).toEqual({ driver: 'wooricard', problem: 'invalid' });
    expect(resolveWelfareDriver('chrome', true)).toEqual({ driver: 'wooricard', problem: 'invalid' });
  });
});

describe('resolveAsanaDriver', () => {
  it('talks to the real Asana by default', () => {
    expect(resolveAsanaDriver(undefined, false)).toEqual({ driver: 'asana', problem: null });
    expect(resolveAsanaDriver('', true)).toEqual({ driver: 'asana', problem: null });
    expect(resolveAsanaDriver('asana', true)).toEqual({ driver: 'asana', problem: null });
  });

  it('allows the fake Asana in development only', () => {
    expect(resolveAsanaDriver('fake', false)).toEqual({ driver: 'fake', problem: null });
    expect(resolveAsanaDriver('fake', true)).toEqual({ driver: 'asana', problem: 'refused' });
  });

  it('falls back to the real Asana for an unknown value', () => {
    expect(resolveAsanaDriver('FAKE', false)).toEqual({ driver: 'asana', problem: 'invalid' });
    expect(resolveAsanaDriver('mock', true)).toEqual({ driver: 'asana', problem: 'invalid' });
  });
});

describe('resolveUserDataDir', () => {
  const absolute = resolve('deeri-mock-profile');

  it('keeps the default folder when nothing is configured', () => {
    expect(resolveUserDataDir(undefined, false)).toEqual({ dir: null, problem: null });
    expect(resolveUserDataDir('', false)).toEqual({ dir: null, problem: null });
    expect(resolveUserDataDir('   ', false)).toEqual({ dir: null, problem: null });
  });

  it('uses an absolute folder in a development run', () => {
    expect(resolveUserDataDir(absolute, false)).toEqual({ dir: absolute, problem: null });
    expect(resolveUserDataDir(`  ${absolute}  `, false)).toEqual({ dir: absolute, problem: null });
    expect(resolveUserDataDir(join(absolute, 'a', '..', 'b'), false)).toEqual({ dir: join(absolute, 'b'), problem: null });
  });

  it('refuses a relative path, which would depend on where the app was started', () => {
    expect(resolveUserDataDir('mock-profile', false)).toEqual({ dir: null, problem: 'invalid' });
    expect(resolveUserDataDir('./mock-profile', false)).toEqual({ dir: null, problem: 'invalid' });
    expect(resolveUserDataDir(`${absolute}\0x`, false)).toEqual({ dir: null, problem: 'invalid' });
  });

  it('is ignored in a packaged build, whatever the value', () => {
    expect(resolveUserDataDir(absolute, true)).toEqual({ dir: null, problem: 'refused' });
    expect(resolveUserDataDir('mock-profile', true)).toEqual({ dir: null, problem: 'refused' });
    expect(resolveUserDataDir(undefined, true)).toEqual({ dir: null, problem: null });
  });
});
