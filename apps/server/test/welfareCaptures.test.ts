import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { WelfareCaptureDto, WelfareCaptureImageDto, WelfareOverviewDto } from '@deeri/shared';
import { PNG } from 'pngjs';
import { captureMessage } from '../src/features/welfare/messages.js';
import { drawSignature } from '../src/features/welfare/signature.js';
import {
  call,
  dataOf,
  errorCodeOf,
  pngHeaderOnly,
  solidPng,
  teamInvariantViolations,
} from './helpers/testApp.js';
import {
  countRows,
  createWelfareTeam,
  DAY,
  flush,
  HOUR,
  reportFailure,
  uploadCapture,
  type WelfareTeam,
} from './helpers/welfare.js';

const STROKES = {
  strokes: [
    [
      { x: 0.2, y: 0.5 },
      { x: 0.8, y: 0.5 },
    ],
  ],
};

const PNG_120 = solidPng(120, 80);

let team: WelfareTeam;
beforeEach(async () => {
  team = await createWelfareTeam();
});
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const token = () => team.member.token;
const info = async (month: string, t = token()) =>
  dataOf(await call<WelfareCaptureDto>(team.ctx, 'GET', `/welfare/captures?month=${month}`, { token: t }));
const image = (month: string, t = token()) =>
  call<WelfareCaptureImageDto>(team.ctx, 'GET', `/welfare/captures/image?month=${month}`, { token: t });
const sign = (month: string, body: object = STROKES, t = token()) =>
  call<WelfareCaptureDto>(team.ctx, 'POST', `/welfare/captures/sign?month=${month}`, { token: t, body });
const fileOf = (userId: string, month: string) => join(team.ctx.capturesDir, team.teamId, userId, `${month}.png`);
const pixelsOf = (base64: string) => PNG.sync.read(Buffer.from(base64, 'base64')).data;
const send = (month = '2026-05', png: Buffer = PNG_120, t = token()) => uploadCapture(team.ctx, t, month, png);
const captureBadge = async () =>
  dataOf(await call<WelfareOverviewDto>(team.ctx, 'GET', '/welfare/overview', { token: token() })).badges.capture;
const captureAlarm = (t = token()) =>
  call(team.ctx, 'PUT', '/welfare/alarms', { token: t, body: { briefing: false, newItems: false, capture: true } });
const dms = () => team.ctx.sender.notifications;

describe('POST /welfare/collect/capture', () => {
  test('stores last month\'s capture, unsigned, for the uploader only', async () => {
    expect(await info('2026-05')).toEqual({ month: '2026-05', capture: null, hasPrev: true, hasNext: true });

    const res = await send();

    expect(dataOf(res)).toEqual({ ok: true });
    expect(await info('2026-05')).toEqual({
      month: '2026-05',
      capture: {
        createdAt: new Date(team.ctx.clock.now()).toISOString(),
        signedAt: null,
        status: 'unsigned',
        signDeadline: new Date(team.ctx.clock.now() + 60 * HOUR).toISOString(),
      },
      hasPrev: true,
      hasNext: true,
    });
    expect(readFileSync(fileOf(team.member.user.id, '2026-05')).equals(PNG_120)).toBe(true);
    expect(existsSync(fileOf(team.manager.user.id, '2026-05'))).toBe(false);
    expect((await info('2026-05', team.manager.token)).capture).toBeNull();
    expect(await captureBadge()).toBe(true);
  });

  test('the image endpoint returns the PNG as base64 with the dimensions read from its header', async () => {
    await send();

    expect(dataOf(await image('2026-05'))).toEqual({
      month: '2026-05',
      mime: 'image/png',
      base64: PNG_120.toString('base64'),
      width: 120,
      height: 80,
      signedAt: null,
      status: 'unsigned',
      signDeadline: new Date(team.ctx.clock.now() + 60 * HOUR).toISOString(),
    });
  });

  test('uploading again replaces an unsigned capture', async () => {
    await send();
    team.ctx.clock.advance(HOUR);

    dataOf(await send('2026-05', solidPng(30, 20)));

    expect(dataOf(await image('2026-05'))).toMatchObject({ width: 30, height: 20, signedAt: null });
    expect(countRows(team.ctx, 'welfare_captures')).toBe(1);
  });

  test('a signed capture is never overwritten: the upload is accepted and silently dropped', async () => {
    await send();
    dataOf(await sign('2026-05'));
    const signed = dataOf(await image('2026-05'));
    team.ctx.clock.advance(HOUR);

    const res = await send('2026-05', solidPng(30, 20));

    expect(dataOf(res)).toEqual({ ok: true });
    expect(dataOf(await image('2026-05'))).toEqual(signed);
  });

  test('only past months within the allowed range are accepted', async () => {
    for (const month of ['2026-06', '2026-07', '2024-12']) {
      const res = await send(month);
      expect(res.status).toBe(400);
      expect(errorCodeOf(res)).toBe('WELFARE_UPLOAD_REJECTED');
    }
    expect(errorCodeOf(await send('2025-01'))).toBeNull();
    expect(team.ctx.db.prepare('SELECT month FROM welfare_captures').all()).toEqual([{ month: '2025-01' }]);
  });

  test('rejects what is not a PNG, judging by the first bytes', async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);

    for (const body of [jpeg, Buffer.from('not a png, just some text that is long enough'), PNG_120.subarray(0, 10)]) {
      const res = await send('2026-05', body);
      expect(res.status).toBe(400);
      expect(errorCodeOf(res)).toBe('WELFARE_UPLOAD_REJECTED');
    }
    expect(countRows(team.ctx, 'welfare_captures')).toBe(0);
    expect(existsSync(fileOf(team.member.user.id, '2026-05'))).toBe(false);
  });

  test('rejects images beyond the size limits from the IHDR alone, and truncated files', async () => {
    const tooBig = [pngHeaderOnly(4001, 100), pngHeaderOnly(100, 40_001), pngHeaderOnly(4000, 15_001), pngHeaderOnly(0, 10)];

    for (const body of [...tooBig, PNG_120.subarray(0, PNG_120.length - 6)]) {
      expect(errorCodeOf(await send('2026-05', body))).toBe('WELFARE_UPLOAD_REJECTED');
    }
    expect(countRows(team.ctx, 'welfare_captures')).toBe(0);
    // 한도 안의 큰 캡처는 받는다(머리글의 크기를 그대로 적는다).
    expect(errorCodeOf(await send('2026-05', pngHeaderOnly(1920, 30_000)))).toBeNull();
    expect(team.ctx.db.prepare('SELECT width, height FROM welfare_captures').get()).toEqual({
      width: 1920,
      height: 30_000,
    });
  });

  test('the body may be far above the default limit, but not above the capture limit', async () => {
    const padded = Buffer.concat([PNG_120.subarray(0, PNG_120.length - 12), Buffer.alloc(300_000), PNG_120.subarray(-12)]);
    expect(errorCodeOf(await send('2026-05', padded))).toBeNull();

    const res = await call(team.ctx, 'POST', '/welfare/collect/capture', {
      token: token(),
      body: { month: '2026-05', pngBase64: 'A'.repeat(16_200_000) },
    });
    expect(res.status).toBe(413);
  });

  test('a month without a capture is WELFARE_CAPTURE_NOT_FOUND, also when the file went missing', async () => {
    const none = await image('2026-04');
    expect(none.status).toBe(404);
    expect(errorCodeOf(none)).toBe('WELFARE_CAPTURE_NOT_FOUND');
    expect(errorCodeOf(await sign('2026-04'))).toBe('WELFARE_CAPTURE_NOT_FOUND');

    await send();
    team.ctx.db.prepare(`UPDATE welfare_captures SET file_path = 'gone/gone/2026-05.png'`).run();
    expect(errorCodeOf(await image('2026-05'))).toBe('WELFARE_CAPTURE_NOT_FOUND');
  });
});

describe('capture DM', () => {
  test('is sent once, when the capture first arrives, to a user with the capture alarm on', async () => {
    await captureAlarm();

    await send();
    await flush();

    expect(dms()).toEqual([{ slackId: team.member.user.slackId, text: captureMessage('2026-05') }]);

    await send('2026-05', solidPng(30, 20));
    await flush();
    expect(dms()).toHaveLength(1);
  });

  test('is not sent with the alarm off or before the balance is entered', async () => {
    await send();
    await captureAlarm(team.manager.token);
    team.ctx.db.prepare('DELETE FROM welfare_prev_balances WHERE user_id = ?').run(team.manager.user.id);
    await send('2026-05', PNG_120, team.manager.token);
    await flush();

    expect(dms()).toEqual([]);
    expect(countRows(team.ctx, 'welfare_captures')).toBe(2);
  });
});

describe('POST /welfare/captures/sign', () => {
  beforeEach(async () => {
    await send();
    await send('2026-05', PNG_120, team.manager.token);
    team.ctx.clock.advance(HOUR);
  });

  test('draws the signature into the image, replaces the file and records when', async () => {
    const before = dataOf(await image('2026-05')).base64;

    const res = await sign('2026-05');

    const signedAt = new Date(team.ctx.clock.now()).toISOString();
    expect(res.status).toBe(200);
    expect(dataOf(res).capture).toMatchObject({ signedAt });
    const after = dataOf(await image('2026-05'));
    expect(after).toMatchObject({ width: 120, height: 80, signedAt });
    expect(after.base64).not.toBe(before);
    const original = pixelsOf(before);
    const signed = pixelsOf(after.base64);
    const changed = signed.filter((value, index) => value !== original[index]).length;
    expect(changed).toBeGreaterThan(100);
    // 선 한가운데는 잉크, 모서리는 그대로
    const middle = (40 * 120 + 60) * 4;
    expect(signed[middle]).toBeLessThan(60);
    expect(signed[0]).toBe(255);
  });

  test('the unsigned original no longer exists anywhere on disk', async () => {
    const original = readFileSync(fileOf(team.member.user.id, '2026-05'));

    dataOf(await sign('2026-05'));

    const dir = join(team.ctx.capturesDir, team.teamId, team.member.user.id);
    expect(readdirSync(dir)).toEqual(['2026-05.png']);
    expect(readFileSync(fileOf(team.member.user.id, '2026-05')).equals(original)).toBe(false);
    // 다른 사람의 캡처는 그대로다.
    expect(readFileSync(fileOf(team.manager.user.id, '2026-05')).equals(original)).toBe(true);
  });

  test('signing twice is WELFARE_CAPTURE_SIGNED and leaves the first signature alone', async () => {
    dataOf(await sign('2026-05'));
    const first = dataOf(await image('2026-05'));
    team.ctx.clock.advance(HOUR);

    const again = await sign('2026-05', { strokes: [[{ x: 0.1, y: 0.1 }]] });

    expect(again.status).toBe(409);
    expect(errorCodeOf(again)).toBe('WELFARE_CAPTURE_SIGNED');
    expect(dataOf(await image('2026-05'))).toEqual(first);
    expect(dataOf(await call<WelfareOverviewDto>(team.ctx, 'GET', '/welfare/overview', { token: token() })).badges.capture).toBe(false);
  });

  test('a scribble too long for the stored image size is refused before the image is decoded', async () => {
    const zigzag = Array.from({ length: 2000 }, (_, i) => ({ x: i % 2, y: (i % 3) / 2 }));
    // 파일을 못 푸는 내용으로 바꿔 둔다. 풀어 보기 전에 거절하므로 500이 아니라 VALIDATION이다.
    writeFileSync(fileOf(team.member.user.id, '2026-05'), 'broken');
    const res = await sign('2026-05', { strokes: [zigzag] });

    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('VALIDATION');
    expect((await info('2026-05')).capture?.signedAt).toBeNull();
  });

  test('a stored capture beyond the size limits cannot be signed', async () => {
    team.ctx.db.prepare('UPDATE welfare_captures SET height = 40001 WHERE user_id = ?').run(team.member.user.id);

    expect(errorCodeOf(await sign('2026-05'))).toBe('VALIDATION');
    expect((await info('2026-05')).capture?.signedAt).toBeNull();
  });

  test('a blocked user cannot sign', async () => {
    for (let i = 0; i < 3; i += 1) await reportFailure(team.ctx, token());

    expect(errorCodeOf(await sign('2026-05'))).toBe('WELFARE_REVERIFY_REQUIRED');
  });

  test('accepts a long signature above the default body limit, but not an oversized body', async () => {
    const stroke = Array.from({ length: 1500 }, (_, i) => ({ x: 0.2 + (i % 50) / 1000, y: 0.5 + (i % 7) / 1000 }));
    const big = { strokes: [stroke, stroke, stroke] };
    expect(JSON.stringify(big).length).toBeGreaterThan(32 * 1024);

    expect((await sign('2026-05', big)).status).toBe(200);

    const huge = { strokes: Array.from({ length: 200 }, () => stroke.map((p) => ({ x: p.x + 0.000001, y: p.y }))) };
    expect(JSON.stringify(huge).length).toBeGreaterThan(512 * 1024);
    expect(errorCodeOf(await sign('2026-05', huge, team.manager.token))).toBe('VALIDATION');
  });

  test('other routes keep the small body limit', async () => {
    const padded = { briefing: true, newItems: true, capture: true, pad: 'x'.repeat(40 * 1024) };
    const res = await call(team.ctx, 'PUT', '/welfare/alarms', { token: token(), body: padded });
    expect(res.status).toBe(413);
  });
});

describe('signing while the server stays responsive', () => {
  test('the real renderer draws in a worker thread and gives the same image', async () => {
    const own = await createWelfareTeam(undefined, { signatureRenderer: 'worker' });
    try {
      await uploadCapture(own.ctx, own.member.token, '2026-05', PNG_120);

      const res = await call<WelfareCaptureDto>(own.ctx, 'POST', '/welfare/captures/sign?month=2026-05', {
        token: own.member.token,
        body: STROKES,
      });

      expect(res.status).toBe(200);
      const stored = readFileSync(join(own.ctx.capturesDir, own.teamId, own.member.user.id, '2026-05.png'));
      expect(stored.equals(drawSignature(PNG_120, STROKES.strokes))).toBe(true);
    } finally {
      await own.ctx.app.close();
    }
  }, 30_000);

  test('a capture replaced or signed while the signature was being drawn is not overwritten', async () => {
    let during: () => Promise<unknown> = async () => undefined;
    const own = await createWelfareTeam(undefined, {
      signatureRenderer: async (png, strokes) => {
        await during();
        return drawSignature(png, strokes);
      },
    });
    const signOwn = () =>
      call<WelfareCaptureDto>(own.ctx, 'POST', '/welfare/captures/sign?month=2026-05', {
        token: own.member.token,
        body: STROKES,
      });
    const file = join(own.ctx.capturesDir, own.teamId, own.member.user.id, '2026-05.png');
    try {
      await uploadCapture(own.ctx, own.member.token, '2026-05', PNG_120);

      // 그리는 사이에 PC가 새 캡처를 올렸다.
      const newer = solidPng(30, 20);
      during = () => uploadCapture(own.ctx, own.member.token, '2026-05', newer);
      expect(errorCodeOf(await signOwn())).toBe('VALIDATION');
      expect(readFileSync(file).equals(newer)).toBe(true);

      // 그리는 사이에 캡처가 없어졌다.
      during = async () => own.ctx.db.prepare('DELETE FROM welfare_captures').run();
      expect(errorCodeOf(await signOwn())).toBe('WELFARE_CAPTURE_NOT_FOUND');

      // 그리는 사이에 다른 창에서 먼저 서명했다.
      await uploadCapture(own.ctx, own.member.token, '2026-05', PNG_120);
      during = async () => {
        during = async () => undefined;
        dataOf(await signOwn());
      };
      expect(errorCodeOf(await signOwn())).toBe('WELFARE_CAPTURE_SIGNED');
      expect(readFileSync(file).equals(drawSignature(PNG_120, STROKES.strokes))).toBe(true);
    } finally {
      await own.ctx.app.close();
    }
  });
});

describe('daily purge', () => {
  test('drops transactions before last January 1 and captures before last January, files included', async () => {
    const insertTx = (approvalNo: string, date: string) =>
      team.ctx.db
        .prepare(
          `INSERT INTO welfare_transactions (user_id, team_id, approval_no, date, merchant, amount, first_seen_at, acknowledged_at)
           VALUES (?, ?, ?, ?, '가게', 1000, 1, 1)`,
        )
        .run(team.member.user.id, team.teamId, approvalNo, date);
    insertTx('KEEP', '2026-01-01');
    insertTx('EDGE', '2025-12-31');
    await send();
    await send('2026-05', PNG_120, team.manager.token);
    team.ctx.db
      .prepare(
        `INSERT INTO welfare_month_state (user_id, team_id, month, collected_at, empty_pending)
         VALUES (?, ?, '2025-12', 1, 1), (?, ?, '2026-01', 1, 1)`,
      )
      .run(team.member.user.id, team.teamId, team.member.user.id, team.teamId);
    // 반년 뒤: 2027년이 되면 보관 범위가 2026-01-01부터로 바뀐다.
    team.ctx.clock.advance(210 * DAY);
    team.ctx.db.prepare(`INSERT INTO welfare_job_runs VALUES ('briefing', 'old', 0)`).run();
    team.ctx.db
      .prepare(
        `INSERT INTO welfare_captures (user_id, team_id, month, file_path, width, height, created_at)
         SELECT user_id, team_id, '2025-12', file_path, width, height, created_at
         FROM welfare_captures WHERE user_id = ?`,
      )
      .run(team.manager.user.id);

    team.ctx.welfare.jobs.purge();

    expect(
      team.ctx.db.prepare('SELECT approval_no FROM welfare_transactions ORDER BY approval_no').all(),
    ).toEqual([{ approval_no: 'KEEP' }]);
    expect(team.ctx.db.prepare('SELECT DISTINCT month FROM welfare_captures').all()).toEqual([{ month: '2026-05' }]);
    // 2025-12 행이 가리키던 파일(관리자의 5월 캡처와 같은 파일)은 지워졌다.
    expect(existsSync(fileOf(team.manager.user.id, '2026-05'))).toBe(false);
    expect(existsSync(fileOf(team.member.user.id, '2026-05'))).toBe(true);
    expect(countRows(team.ctx, 'welfare_job_runs', `run_key = 'old'`)).toBe(0);
    // 비어 있음 표시도 보관 범위 밖의 달 것은 지운다.
    expect(
      team.ctx.db.prepare(`SELECT month FROM welfare_month_state WHERE empty_pending = 1`).all(),
    ).toEqual([{ month: '2026-01' }]);
  });

  test('before old months are dropped, an old balance anchor is carried forward so the balance does not jump', async () => {
    const userId = team.member.user.id;
    team.ctx.db
      .prepare(`UPDATE welfare_prev_balances SET month = '2025-11', amount = 40000 WHERE user_id = ?`)
      .run(userId);
    team.ctx.db
      .prepare(
        `INSERT INTO welfare_transactions (user_id, team_id, approval_no, date, merchant, amount, first_seen_at, acknowledged_at)
         VALUES (?, ?, 'N1', '2025-11-10', '가게', 100000, 1, 1), (?, ?, 'D1', '2025-12-10', '가게', 250000, 1, 1)`,
      )
      .run(userId, team.teamId, userId, team.teamId);
    const summary = async () =>
      dataOf(await call<{ prevBalance: number }>(team.ctx, 'GET', '/welfare/summary', { token: token() })).prevBalance;
    team.ctx.clock.advance(210 * DAY);
    // 세션은 30일이면 끝난다. 반년 뒤에도 같은 토큰으로 물어볼 수 있게 늘려 둔다.
    team.ctx.db.prepare('UPDATE sessions SET expires_at = ?').run(team.ctx.clock.now() + DAY);
    const before = await summary();

    team.ctx.welfare.jobs.purge();

    expect(countRows(team.ctx, 'welfare_transactions', `date < '2026-01-01'`)).toBe(0);
    expect(team.ctx.db.prepare('SELECT month, amount FROM welfare_prev_balances WHERE user_id = ?').get(userId)).toEqual(
      // 40,000 + (300,000 - 100,000) + (300,000 - 250,000)
      { month: '2026-01', amount: 290_000 },
    );
    expect(await summary()).toBe(before);
  });
});
