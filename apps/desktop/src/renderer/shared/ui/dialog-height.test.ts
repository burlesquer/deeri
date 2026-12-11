import { describe, expect, it } from 'vitest';
import { DIALOG_WINDOW_MARGIN, tallestDialog, windowHeightForDialog, withDialogHeight } from './dialog-height';

describe('windowHeightForDialog', () => {
  it('asks for nothing while no dialog is open', () => {
    expect(windowHeightForDialog(0)).toBe(0);
  });

  it('adds room around the dialog, rounding fractional heights up', () => {
    expect(windowHeightForDialog(618)).toBe(618 + DIALOG_WINDOW_MARGIN);
    expect(windowHeightForDialog(440.2)).toBe(441 + DIALOG_WINDOW_MARGIN);
  });
});

describe('stacked dialogs', () => {
  it('needs nothing while none is open', () => {
    expect(tallestDialog({})).toBe(0);
  });

  it('follows the tallest of the open dialogs', () => {
    const profile = withDialogHeight({}, 'profile', 320);
    const withConfirm = withDialogHeight(profile, 'confirm', 180);

    expect(tallestDialog(profile)).toBe(320);
    expect(tallestDialog(withConfirm)).toBe(320);
    expect(tallestDialog(withDialogHeight(withConfirm, 'confirm', 400))).toBe(400);
  });

  it('keeps the height of the dialog underneath when the one on top closes', () => {
    const both = withDialogHeight(withDialogHeight({}, 'profile', 320), 'confirm', 400);
    const closed = withDialogHeight(both, 'confirm', 0);

    expect(closed).toEqual({ profile: 320 });
    expect(tallestDialog(closed)).toBe(320);
    expect(tallestDialog(withDialogHeight(closed, 'profile', 0))).toBe(0);
  });

  it('returns a new record instead of changing the one it was given', () => {
    const before = Object.freeze({ profile: 320 });

    expect(withDialogHeight(before, 'confirm', 100)).toEqual({ profile: 320, confirm: 100 });
    expect(before).toEqual({ profile: 320 });
  });
});
