import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { AssetSlackDto, WelfareSlackDto } from '@deeri/shared';
import { createSecretBox } from '../src/features/welfare/secretBox.js';
import { confirm, createAssetTeam, sendCollection, type AssetTeam } from './helpers/assets.js';
import {
  call,
  createTeamWithAdmin,
  dataOf,
  errorCodeOf,
  teamInvariantViolations,
  TEST_WELFARE_KEY,
} from './helpers/testApp.js';
import { countRows, flush, setPrevBalance, verifyCard } from './helpers/welfare.js';

const ASSET_TOKEN = 'xoxb-asset-secret-A55E';
const WELFARE_TOKEN = 'xoxb-welfare-secret-9f3a';

let team: AssetTeam;
beforeEach(async () => {
  team = await createAssetTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const mgr = () => team.manager.token;
const mem = () => team.member.token;
const describeBot = async (token = mgr()) =>
  dataOf(await call<AssetSlackDto>(team.ctx, 'GET', '/assets/admin/slack', { token }));
const register = (botToken: unknown, token = mgr()) =>
  call<AssetSlackDto>(team.ctx, 'PUT', '/assets/admin/slack', { token, body: { botToken } });
const remove = (token = mgr()) => call<AssetSlackDto>(team.ctx, 'DELETE', '/assets/admin/slack', { token });
const assetRow = () => team.ctx.db.prepare('SELECT * FROM asset_team_slack WHERE team_id = ?').get(team.teamId);
const welfareRow = () => team.ctx.db.prepare('SELECT * FROM welfare_team_slack WHERE team_id = ?').get(team.teamId);

describe('asset slack bot', () => {
  test('with nothing registered the default bot is used', async () => {
    expect(await describeBot()).toEqual({ mode: 'default', custom: null });

    dataOf(await sendCollection(team.ctx, mgr()));
    await flush();

    expect(team.ctx.sender.notifications.map((dm) => dm.slackId).sort()).toEqual(['U0000AAAA', 'U0000BBBB']);
    expect(team.ctx.slack.sent).toEqual([]);
  });

  test('a token is verified with a test DM before it is saved, stored encrypted and shown masked', async () => {
    const res = await register(ASSET_TOKEN);

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({
      mode: 'custom',
      custom: {
        botName: 'welfare-bot',
        workspace: '픽셀 워크스페이스',
        tokenMasked: 'xoxb-****-A55E',
        verifiedAt: new Date(team.ctx.clock.now()).toISOString(),
        lastError: null,
      },
    });
    expect(team.ctx.slack.verified).toEqual([
      { token: ASSET_TOKEN, testMessage: { slackId: 'U0000AAAA', text: '✅ Deeri 자산 알림 봇이 연결됐습니다. (픽셀팀)' } },
    ]);
    expect(String(assetRow()?.['token_enc'])).toMatch(/^v2:/);
    expect(JSON.stringify(assetRow())).not.toContain('secret');
    expect(JSON.stringify(await describeBot())).not.toContain('secret');
  });

  test.each(['INVALID_TOKEN', 'MISSING_SCOPE', 'DM_FAILED', 'UNREACHABLE'] as const)(
    'a token that fails verification (%s) is refused and nothing is saved',
    async (reason) => {
      team.ctx.slack.check = { ok: false, reason };

      const res = await register(ASSET_TOKEN);

      expect(res.status).toBe(400);
      expect(errorCodeOf(res)).toBe('WELFARE_SLACK_TOKEN_INVALID');
      expect(assetRow()).toBeUndefined();
    },
  );

  test('a failed replacement keeps the working token; removing goes back to the default bot', async () => {
    dataOf(await register(ASSET_TOKEN));
    team.ctx.slack.check = { ok: false, reason: 'INVALID_TOKEN' };

    expect(errorCodeOf(await register('xoxb-other-token-0000'))).toBe('WELFARE_SLACK_TOKEN_INVALID');
    expect((await describeBot()).custom?.tokenMasked).toBe('xoxb-****-A55E');

    expect(dataOf(await remove())).toEqual({ mode: 'default', custom: null });
    expect(assetRow()).toBeUndefined();
    expect(dataOf(await remove()).mode).toBe('default');
  });

  test('only the asset manager may see or change it', async () => {
    expect(errorCodeOf(await call(team.ctx, 'GET', '/assets/admin/slack', { token: mem() }))).toBe('FORBIDDEN');
    expect(errorCodeOf(await register(ASSET_TOKEN, mem()))).toBe('FORBIDDEN');
    expect(errorCodeOf(await remove(mem()))).toBe('FORBIDDEN');
    expect(errorCodeOf(await register(''))).toBe('VALIDATION');
    expect(team.ctx.slack.verified).toEqual([]);
  });

  test('asset DMs go out with the team\'s asset bot, and another team still uses the default', async () => {
    const other = await createTeamWithAdmin(team.ctx, 'U0000EEEE', 'other_admin', '다른팀');
    dataOf(await register(ASSET_TOKEN));
    team.ctx.sender.notifications.length = 0;

    dataOf(await sendCollection(team.ctx, mgr()));
    dataOf(await sendCollection(team.ctx, other.admin.token));
    await flush();

    expect(team.ctx.slack.sent.map((dm) => [dm.token, dm.slackId]).sort()).toEqual([
      [ASSET_TOKEN, 'U0000AAAA'],
      [ASSET_TOKEN, 'U0000BBBB'],
    ]);
    expect(team.ctx.slack.sent[0]?.text).toContain('자산 취합 요청');
    expect(team.ctx.sender.notifications.map((dm) => dm.slackId)).toEqual(['U0000EEEE']);
  });

  test('a revoked asset token is shown to the manager and is not replaced by the default bot', async () => {
    dataOf(await register(ASSET_TOKEN));
    dataOf(await sendCollection(team.ctx, mgr()));
    dataOf(await confirm(team.ctx, mem()));
    dataOf(await confirm(team.ctx, mgr()));
    await flush();
    team.ctx.sender.notifications.length = 0;
    team.ctx.slack.sent.length = 0;
    team.ctx.slack.sendError = 'token_revoked';

    const res = await sendCollection(team.ctx, mgr());
    await flush();

    expect(res.status).toBe(200);
    expect(team.ctx.slack.sent).toEqual([]);
    expect(team.ctx.sender.notifications).toEqual([]);
    expect((await describeBot()).custom?.lastError).toBe('token_revoked');
  });
});

describe('asset and welfare bots are stored separately', () => {
  const welfareBot = async () =>
    dataOf(await call<WelfareSlackDto>(team.ctx, 'GET', '/welfare/admin/slack', { token: mgr() }));
  const registerWelfare = () =>
    call<WelfareSlackDto>(team.ctx, 'PUT', '/welfare/admin/slack', { token: mgr(), body: { botToken: WELFARE_TOKEN } });

  beforeEach(async () => {
    // 복후비 관리자 메뉴는 카드 인증을 마친 사람만 쓸 수 있다.
    await verifyCard(team.ctx, mgr());
    await setPrevBalance(team.ctx, mgr(), team.manager.user.id);
  });

  test('registering one leaves the other on the default bot', async () => {
    dataOf(await register(ASSET_TOKEN));

    expect(await welfareBot()).toEqual({ mode: 'default', custom: null });
    expect(welfareRow()).toBeUndefined();

    dataOf(await remove());
    dataOf(await registerWelfare());

    expect(await describeBot()).toEqual({ mode: 'default', custom: null });
    expect(assetRow()).toBeUndefined();
    expect(countRows(team.ctx, 'welfare_team_slack')).toBe(1);
  });

  test('each feature keeps and sends with its own token; removing one keeps the other', async () => {
    dataOf(await registerWelfare());
    dataOf(await register(ASSET_TOKEN));

    expect((await welfareBot()).custom?.tokenMasked).toBe('xoxb-****-9f3a');
    expect((await describeBot()).custom?.tokenMasked).toBe('xoxb-****-A55E');

    dataOf(await sendCollection(team.ctx, mgr()));
    await flush();
    expect(new Set(team.ctx.slack.sent.map((dm) => dm.token))).toEqual(new Set([ASSET_TOKEN]));

    dataOf(await call(team.ctx, 'DELETE', '/welfare/admin/slack', { token: mgr() }));
    expect((await describeBot()).custom?.tokenMasked).toBe('xoxb-****-A55E');
    expect((await welfareBot()).mode).toBe('default');
  });

  test('a welfare ciphertext pasted into the asset table cannot be read as an asset token', async () => {
    dataOf(await registerWelfare());
    dataOf(await register(ASSET_TOKEN));
    const secrets = createSecretBox(TEST_WELFARE_KEY);
    // 같은 키지만 묶인 범위가 다르다.
    expect(secrets.decrypt(String(welfareRow()?.['token_enc']), team.teamId)).toBe(WELFARE_TOKEN);
    expect(() => secrets.decrypt(String(assetRow()?.['token_enc']), team.teamId)).toThrow();
    team.ctx.db
      .prepare('UPDATE asset_team_slack SET token_enc = (SELECT token_enc FROM welfare_team_slack WHERE team_id = ?)')
      .run(team.teamId);
    team.ctx.slack.sent.length = 0;

    dataOf(await sendCollection(team.ctx, mgr()));
    await flush();

    expect(team.ctx.slack.sent).toEqual([]);
    expect((await describeBot()).custom?.lastError).toBe('token_unreadable');
    expect((await welfareBot()).custom?.lastError).toBeNull();
  });
});
