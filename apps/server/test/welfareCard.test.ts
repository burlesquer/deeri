import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { WelfareAccountDto } from '@deeri/shared';
import { call, dataOf, item, teamInvariantViolations, TEST_WELFARE_KEY } from './helpers/testApp.js';
import {
  cardNumberOf,
  countRows,
  createWelfareTeam,
  HOUR,
  reportVerified,
  upload,
  uploadCapture,
  type WelfareTeam,
} from './helpers/welfare.js';
import { createCardVault } from '../src/features/welfare/cardVault.js';
import { createSecretBox } from '../src/features/welfare/secretBox.js';

const MEMBER_CARD = cardNumberOf('5678');

let team: WelfareTeam;
beforeEach(async () => {
  team = await createWelfareTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const account = async (token = team.member.token) =>
  dataOf(await call<WelfareAccountDto>(team.ctx, 'GET', '/welfare/account', { token }));
const storedOf = (userId: string) =>
  team.ctx.db.prepare('SELECT card_suffix, card_number_enc FROM welfare_accounts WHERE user_id = ?').get(userId);
const fill = async () => {
  dataOf(await upload(team.ctx, team.member.token, [item('A1', '2026-06-03', 12_000)]));
  dataOf(await uploadCapture(team.ctx, team.member.token, '2026-05'));
};
const dataRows = () =>
  ['welfare_transactions', 'welfare_captures', 'welfare_collect_state'].map((table) =>
    countRows(team.ctx, table, `user_id = '${team.member.user.id}'`),
  );

describe('full card number on the welfare account', () => {
  test('the account shows the number masked, with the suffix derived from it', async () => {
    expect((await account()).verified).toEqual({
      cardLoginIdMasked: 'wo*******',
      cardSuffix: '5678',
      cardNumberMasked: '9420-****-****-5678',
      verifiedAt: expect.stringMatching(/^2026-06-15T/),
    });
  });

  test('it is stored encrypted and bound to the user: round trip with the key, unreadable as another user', () => {
    const row = storedOf(team.member.user.id);
    const enc = String(row?.['card_number_enc']);
    const box = createSecretBox(TEST_WELFARE_KEY);

    expect(row?.['card_suffix']).toBe('5678');
    expect(enc).toMatch(/^v2:/);
    expect(enc).not.toContain(MEMBER_CARD);
    expect(box.decrypt(enc, team.member.user.id)).toBe(MEMBER_CARD);
    expect(() => box.decrypt(enc, team.manager.user.id)).toThrow();
    expect(() => box.decrypt(enc, team.teamId)).toThrow();
    expect(() => createSecretBox(Buffer.alloc(32, 9)).decrypt(enc, team.member.user.id)).toThrow();
  });

  test('the plaintext number is nowhere in the database file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deeri-card-'));
    try {
      const file = join(dir, 'copy.sqlite');
      team.ctx.db.exec(`VACUUM INTO '${file.replaceAll('\\', '/')}'`);
      const bytes = readFileSync(file);

      expect(bytes.length).toBeGreaterThan(1000);
      expect(bytes.includes(Buffer.from('wo*******'))).toBe(true);
      for (const needle of [MEMBER_CARD, cardNumberOf('1234'), '942012345678', '9420-1234-5678']) {
        expect([needle, bytes.includes(Buffer.from(needle))]).toEqual([needle, false]);
        expect([needle, bytes.includes(Buffer.from(needle, 'utf16le'))]).toEqual([needle, false]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('no response other than the ledger carries the full number', async () => {
    const urls = [
      '/welfare/account',
      '/welfare/overview',
      '/welfare/admin/members',
      '/welfare/admin/collect-status',
      '/welfare/collect/plan',
      '/teams/mine',
      '/me',
    ];
    const bodies = [JSON.stringify((await reportVerified(team.ctx, team.member.token, MEMBER_CARD)).body)];
    for (const url of urls) {
      bodies.push(JSON.stringify((await call(team.ctx, 'GET', url, { token: team.manager.token })).body));
    }

    for (const body of bodies) {
      expect(body).not.toContain(MEMBER_CARD);
      expect(body).not.toContain(cardNumberOf('1234'));
      expect(body).not.toContain('12345678');
    }
  });

  test('re-verifying with the same number keeps the data', async () => {
    await fill();
    team.ctx.clock.advance(HOUR);

    dataOf(await reportVerified(team.ctx, team.member.token, MEMBER_CARD));

    expect(dataRows()).toEqual([1, 1, 1]);
  });

  test('a different suffix is a different card: the old card\'s data is wiped', async () => {
    await fill();

    const after = dataOf(await reportVerified(team.ctx, team.member.token, cardNumberOf('9999')));

    expect(after.verified).toMatchObject({ cardSuffix: '9999', cardNumberMasked: '9420-****-****-9999' });
    expect(dataRows()).toEqual([0, 0, 0]);
  });

  test('the same suffix with a different full number is a different card too', async () => {
    await fill();

    const after = dataOf(await reportVerified(team.ctx, team.member.token, cardNumberOf('5678', '553112345678')));

    expect(after.verified).toMatchObject({ cardSuffix: '5678', cardNumberMasked: '5531-****-****-5678' });
    expect(dataRows()).toEqual([0, 0, 0]);
  });
});

describe('accounts verified before the full number was collected', () => {
  beforeEach(() => {
    team.ctx.db.prepare('UPDATE welfare_accounts SET card_number_enc = NULL WHERE user_id = ?').run(team.member.user.id);
  });

  test('keep working with the suffix only and show no masked number', async () => {
    expect((await account()).verified).toMatchObject({ cardSuffix: '5678', cardNumberMasked: null });
    expect((await account()).status).toBe('verified');
    expect((await upload(team.ctx, team.member.token, [item('A1', '2026-06-03', 12_000)])).status).toBe(200);
  });

  test('re-verifying with the same suffix fills the number in and keeps the data', async () => {
    await fill();

    const after = dataOf(await reportVerified(team.ctx, team.member.token, MEMBER_CARD));

    expect(after.verified?.cardNumberMasked).toBe('9420-****-****-5678');
    expect(dataRows()).toEqual([1, 1, 1]);
    expect(storedOf(team.member.user.id)?.['card_number_enc']).toMatch(/^v2:/);
  });

  test('re-verifying with another suffix still wipes', async () => {
    await fill();

    dataOf(await reportVerified(team.ctx, team.member.token, cardNumberOf('9999')));

    expect(dataRows()).toEqual([0, 0, 0]);
  });
});

describe('card vault', () => {
  const vault = createCardVault(createSecretBox(Buffer.alloc(32, 3)));

  test('seals per user and opens only for that user', () => {
    const sealed = vault.seal('user-1', '1234567890123456');

    expect(sealed).not.toContain('1234567890123456');
    expect(vault.open({ userId: 'user-1', cardNumberEnc: sealed })).toBe('1234567890123456');
    expect(vault.open({ userId: 'user-2', cardNumberEnc: sealed })).toBeNull();
  });

  test('an unknown or unreadable number is null, never an error', () => {
    expect(vault.open({ userId: 'user-1', cardNumberEnc: null })).toBeNull();
    expect(vault.open({ userId: 'user-1', cardNumberEnc: 'v1:old:format:x' })).toBeNull();
    expect(vault.open({ userId: 'user-1', cardNumberEnc: 'garbage' })).toBeNull();
  });
});
