import { describe, expect, it } from 'vitest';
import { fail, ok } from '../../common/result';
import { createAsanaAccountSync } from './account-sync';

function world(gid: string | null = '100') {
  const log: string[] = [];
  let saveOk = true;
  let current = 'u';
  const sync = createAsanaAccountSync({
    userGid: async () => gid,
    save: async (value) => {
      log.push(`save:${value}`);
      return saveOk ? ok({ ok: true as const }) : fail('NETWORK', 'x');
    },
    remove: async () => {
      log.push('remove');
      return ok({ ok: true as const });
    },
    notify: async (gids) => {
      log.push(`notify:${gids.join(',')}`);
      return ok({ ok: true as const });
    },
    isCurrent: (userId) => userId === current,
  });
  return { sync, log, failSave: (next: boolean) => void (saveOk = !next), switchTo: (id: string) => void (current = id) };
}

describe('createAsanaAccountSync', () => {
  it('uploads the id once per run, and again after a failure or an unlink', async () => {
    const w = world();
    w.failSave(true);
    await w.sync.upload('u');
    w.failSave(false);
    await w.sync.upload('u');
    await w.sync.upload('u');
    await w.sync.unlinked('u');
    await w.sync.upload('u');
    expect(w.log).toEqual(['save:100', 'save:100', 'remove', 'save:100']);
  });

  it('uploads nothing before the account is verified', async () => {
    const w = world(null);
    await w.sync.upload('u');
    expect(w.log).toEqual([]);
  });

  it('tells the server the attendees other than me, once each, and nothing when I am alone', async () => {
    const w = world();
    await w.sync.booked('u', ['100', '200', '200', '300']);
    await w.sync.booked('u', ['100']);
    await w.sync.booked('u', []);
    expect(w.log).toEqual(['notify:200,300']);
  });

  it('sends nothing for someone who is no longer the one logged in', async () => {
    const w = world();
    w.switchTo('someone-else');
    await w.sync.upload('u');
    await w.sync.unlinked('u');
    await w.sync.booked('u', ['200']);
    expect(w.log).toEqual([]);
  });

  it('swallows failures: booking must not fail because of this', async () => {
    const sync = createAsanaAccountSync({
      userGid: () => Promise.reject(new Error('disk')),
      save: () => Promise.reject(new Error('net')),
      remove: () => Promise.reject(new Error('net')),
      notify: () => Promise.reject(new Error('net')),
      isCurrent: () => true,
    });
    await expect(sync.upload('u')).resolves.toBeUndefined();
    await expect(sync.unlinked('u')).resolves.toBeUndefined();
    await expect(sync.booked('u', ['200'])).resolves.toBeUndefined();
  });
});
