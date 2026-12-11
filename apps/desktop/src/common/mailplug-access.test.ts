import { describe, expect, it } from 'vitest';
import {
  isMailplugRoute,
  NEEDS_MAILPLUG_ACCOUNT_NOTICE,
  NEEDS_MAILPLUG_REVERIFY_NOTICE,
  resolveMailplugRoute,
} from './mailplug-access';

describe('resolveMailplugRoute', () => {
  it('knows which routes are mailplug screens', () => {
    expect(isMailplugRoute('mailplug-leave')).toBe(true);
    expect(isMailplugRoute('mailplug-account')).toBe(true);
    expect(isMailplugRoute('asana-account')).toBe(false);
  });

  it('opens everything once verified', () => {
    expect(resolveMailplugRoute('mailplug-leave', 'verified')).toEqual({ route: 'mailplug-leave', notice: null });
  });

  it('always opens the account screen', () => {
    for (const status of ['none', 'expired', 'verified'] as const) {
      expect(resolveMailplugRoute('mailplug-account', status)).toEqual({ route: 'mailplug-account', notice: null });
    }
  });

  it('sends leave to the account screen without a live login', () => {
    expect(resolveMailplugRoute('mailplug-leave', 'none')).toEqual({
      route: 'mailplug-account',
      notice: NEEDS_MAILPLUG_ACCOUNT_NOTICE,
    });
    expect(resolveMailplugRoute('mailplug-leave', 'expired')).toEqual({
      route: 'mailplug-account',
      notice: NEEDS_MAILPLUG_REVERIFY_NOTICE,
    });
  });

  it('leaves other screens alone', () => {
    expect(resolveMailplugRoute('profile', 'none')).toEqual({ route: 'profile', notice: null });
  });
});
