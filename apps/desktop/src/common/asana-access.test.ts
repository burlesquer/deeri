import { describe, expect, it } from 'vitest';
import {
  isAsanaRoute,
  NEEDS_ASANA_ACCOUNT_NOTICE,
  NEEDS_ASANA_REVERIFY_NOTICE,
  resolveAsanaRoute,
} from './asana-access';

describe('resolveAsanaRoute', () => {
  it('knows which routes are asana screens', () => {
    expect(isAsanaRoute('asana-rooms')).toBe(true);
    expect(isAsanaRoute('asana-account')).toBe(true);
    expect(isAsanaRoute('welfare-account')).toBe(false);
  });

  it('opens everything once verified', () => {
    expect(resolveAsanaRoute('asana-rooms', 'verified')).toEqual({ route: 'asana-rooms', notice: null });
  });

  it('always opens the account screen', () => {
    for (const status of ['none', 'invalid', 'verified'] as const) {
      expect(resolveAsanaRoute('asana-account', status)).toEqual({ route: 'asana-account', notice: null });
    }
  });

  it('sends room booking to the account screen without a usable token', () => {
    expect(resolveAsanaRoute('asana-rooms', 'none')).toEqual({ route: 'asana-account', notice: NEEDS_ASANA_ACCOUNT_NOTICE });
    expect(resolveAsanaRoute('asana-rooms', 'invalid')).toEqual({
      route: 'asana-account',
      notice: NEEDS_ASANA_REVERIFY_NOTICE,
    });
  });

  it('leaves other screens alone', () => {
    expect(resolveAsanaRoute('profile', 'none')).toEqual({ route: 'profile', notice: null });
  });
});
