import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  WELFARE_LIMITS,
  type WelfareCaptureDto,
  type WelfareCaptureImageDto,
  type WelfareCollectStatusDto,
  type WelfareLedgerDto,
  type WelfareLedgerStatusDto,
  type WelfareOverviewDto,
} from '@deeri/shared';
import { drawSignature } from '../src/features/welfare/signature.js';
import { call, dataOf, errorCodeOf, signupAndJoin, solidPng, teamInvariantViolations } from './helpers/testApp.js';
import {
  createWelfareTeam,
  HOUR,
  kst,
  MID_JUNE,
  setPrevBalance,
  uploadCapture,
  verifyCard,
  type WelfareTeam,
} from './helpers/welfare.js';

const MONTH = '2026-05';
const WINDOW = WELFARE_LIMITS.captureSignWindowHours * HOUR;
const MINUTE = 60 * 1000;
const STROKES = { strokes: [[{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }]] };
const PNG_A = solidPng(120, 80);
const PNG_B = solidPng(100, 60);

let team: WelfareTeam;
afterEach(async () => {
  expect(teamInvariantViolations(team.ctx.db)).toEqual([]);
  await team.ctx.app.close();
});

const iso = (epochMs: number) => new Date(epochMs).toISOString();
const captureOf = async (token = team.member.token) =>
  dataOf(await call<WelfareCaptureDto>(team.ctx, 'GET', `/welfare/captures?month=${MONTH}`, { token })).capture;
const imageOf = async (token = team.member.token) =>
  dataOf(await call<WelfareCaptureImageDto>(team.ctx, 'GET', `/welfare/captures/image?month=${MONTH}`, { token }));
const sign = (token = team.member.token) =>
  call<WelfareCaptureDto>(team.ctx, 'POST', `/welfare/captures/sign?month=${MONTH}`, { token, body: STROKES });
const badge = async (token = team.member.token) =>
  dataOf(await call<WelfareOverviewDto>(team.ctx, 'GET', '/welfare/overview', { token })).badges.capture;
const fileOf = (userId: string) => join(team.ctx.capturesDir, team.teamId, userId, `${MONTH}.png`);
const ledgerStatus = (month = MONTH, token = team.manager.token) =>
  call<WelfareLedgerStatusDto>(team.ctx, 'GET', `/welfare/admin/ledger/status?month=${month}`, { token });
const ledger = (month = MONTH, token = team.manager.token) =>
  call<WelfareLedgerDto>(team.ctx, 'GET', `/welfare/admin/ledger?month=${month}`, { token });

describe('capture signing window', () => {
  let issuedAt: number;
  beforeEach(async () => {
    team = await createWelfareTeam();
    issuedAt = team.ctx.clock.now();
    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);
  });

  test('a fresh capture is unsigned and can be signed until 60 hours after it was issued', async () => {
    expect(WELFARE_LIMITS.captureSignWindowHours).toBe(60);
    expect(await captureOf()).toEqual({
      createdAt: iso(issuedAt),
      signedAt: null,
      status: 'unsigned',
      signDeadline: iso(issuedAt + WINDOW),
    });
    expect(await imageOf()).toMatchObject({ status: 'unsigned', signDeadline: iso(issuedAt + WINDOW), signedAt: null });

    team.ctx.clock.advance(WINDOW - MINUTE);
    expect(await captureOf()).toMatchObject({ status: 'unsigned' });

    const res = await sign();

    expect(res.status).toBe(200);
    expect(dataOf(res).capture).toEqual({
      createdAt: iso(issuedAt),
      signedAt: iso(team.ctx.clock.now()),
      status: 'signed',
      signDeadline: iso(issuedAt + WINDOW),
    });
    expect(await imageOf()).toMatchObject({ status: 'signed' });
  });

  test('once the window has passed it counts as signed and signing is refused without touching the file', async () => {
    const original = readFileSync(fileOf(team.member.user.id));
    team.ctx.clock.advance(WINDOW);

    expect(await captureOf()).toMatchObject({ status: 'deemed', signedAt: null, signDeadline: iso(issuedAt + WINDOW) });
    expect(await imageOf()).toMatchObject({ status: 'deemed', signedAt: null });

    const res = await sign();

    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('WELFARE_CAPTURE_SIGN_CLOSED');
    expect(readFileSync(fileOf(team.member.user.id)).equals(original)).toBe(true);
    expect(await captureOf()).toMatchObject({ status: 'deemed', signedAt: null });
  });

  test('a capture signed in time stays signed after the window', async () => {
    dataOf(await sign());
    team.ctx.clock.advance(WINDOW * 2);

    expect(await captureOf()).toMatchObject({ status: 'signed' });
    expect(errorCodeOf(await sign())).toBe('WELFARE_CAPTURE_SIGNED');
  });

  test('the capture badge is on while unsigned in the window and clears on signing', async () => {
    expect(await badge()).toBe(true);
    expect(await badge(team.manager.token)).toBe(false);

    dataOf(await sign());

    expect(await badge()).toBe(false);
  });

  test('the capture badge clears by itself when the window passes', async () => {
    team.ctx.clock.advance(WINDOW - MINUTE);
    expect(await badge()).toBe(true);

    team.ctx.clock.advance(MINUTE);

    expect(await badge()).toBe(false);
  });

  test('uploading again inside the window replaces the image but does not extend the deadline', async () => {
    team.ctx.clock.advance(10 * HOUR);

    expect((await uploadCapture(team.ctx, team.member.token, MONTH, PNG_B)).status).toBe(200);

    expect(await captureOf()).toMatchObject({ createdAt: iso(issuedAt), signDeadline: iso(issuedAt + WINDOW) });
    expect(await imageOf()).toMatchObject({ width: 100, height: 60 });
  });

  test('uploading again after the window leaves the deemed capture as it is', async () => {
    team.ctx.clock.advance(WINDOW + HOUR);

    expect((await uploadCapture(team.ctx, team.member.token, MONTH, PNG_B)).status).toBe(200);

    expect(await captureOf()).toMatchObject({ status: 'deemed', createdAt: iso(issuedAt) });
    expect(await imageOf()).toMatchObject({ width: 120, height: 80 });
    expect(readFileSync(fileOf(team.member.user.id)).equals(PNG_A)).toBe(true);
  });

  test('collect status reports a deemed capture', async () => {
    await uploadCapture(team.ctx, team.manager.token, MONTH, PNG_A);
    dataOf(await sign(team.manager.token));
    team.ctx.clock.advance(WINDOW);

    const status = dataOf(
      await call<WelfareCollectStatusDto>(team.ctx, 'GET', '/welfare/admin/collect-status', { token: team.manager.token }),
    );

    expect(status.members.map((m) => [m.nickname, m.lastMonthCapture])).toEqual([
      ['manager_1', 'signed'],
      ['member_1', 'deemed'],
    ]);
  });
});

describe('signing when the deadline passes while the signature is being drawn', () => {
  test('is refused and the file stays unsigned', async () => {
    let onRender = (): void => undefined;
    team = await createWelfareTeam(MID_JUNE, {
      signatureRenderer: async (png, strokes) => {
        onRender();
        return drawSignature(png, strokes);
      },
    });
    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);
    team.ctx.clock.advance(WINDOW - MINUTE);
    onRender = () => team.ctx.clock.advance(2 * MINUTE);

    const res = await sign();

    expect(errorCodeOf(res)).toBe('WELFARE_CAPTURE_SIGN_CLOSED');
    expect(readFileSync(fileOf(team.member.user.id)).equals(PNG_A)).toBe(true);
    expect(await captureOf()).toMatchObject({ status: 'deemed', signedAt: null });
  });
});

describe('ledger download gate', () => {
  /** 5월이 끝난 다음 날. 5월 캡처가 없는 사람은 6월 3일 12:00 KST(= 6월 1일 00:00 + 60시간)까지 막는다. */
  const START = kst(2026, 6, 2, 10, 0);
  const MISSING_DEADLINE = kst(2026, 6, 1, 0, 0) + WINDOW;
  const moveTo = (epochMs: number) => team.ctx.clock.advance(epochMs - team.ctx.clock.now());
  beforeEach(async () => {
    team = await createWelfareTeam(START);
  });

  const expectNotReady = async (month = MONTH) => {
    const res = await ledger(month);
    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('WELFARE_LEDGER_NOT_READY');
  };
  const blockers = async () =>
    dataOf(await ledgerStatus()).members.filter((m) => m.blocking).map((m) => m.nickname);

  test('status lists every included member with the capture state and who is holding the ledger up', async () => {
    const issuedAt = team.ctx.clock.now();
    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);

    const res = await ledgerStatus();

    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({
      month: MONTH,
      ready: false,
      missingDeadline: iso(MISSING_DEADLINE),
      members: [
        {
          userId: team.manager.user.id,
          nickname: 'manager_1',
          name: 'Name manager',
          character: team.manager.user.character,
          capture: 'none',
          signDeadline: null,
          blocking: true,
        },
        {
          userId: team.member.user.id,
          nickname: 'member_1',
          name: 'Name member',
          character: team.member.user.character,
          capture: 'unsigned',
          signDeadline: iso(issuedAt + WINDOW),
          blocking: true,
        },
      ],
      excludedNicknames: [],
    });
    await expectNotReady();
  });

  test('an unsigned capture blocks the download until it is signed', async () => {
    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);
    await uploadCapture(team.ctx, team.manager.token, MONTH, PNG_A);
    dataOf(await sign(team.manager.token));
    expect(await blockers()).toEqual(['member_1']);
    await expectNotReady();

    dataOf(await sign());

    expect(dataOf(await ledgerStatus())).toMatchObject({ ready: true });
    const res = await ledger();
    expect(res.status).toBe(200);
    expect(dataOf(res)).toMatchObject({ includedCount: 2 });
  });

  test('an unsigned capture issued in time blocks until its own deadline, even past the missing-capture deadline', async () => {
    await uploadCapture(team.ctx, team.manager.token, MONTH, PNG_A);
    dataOf(await sign(team.manager.token));
    moveTo(MISSING_DEADLINE - HOUR);
    const issuedAt = team.ctx.clock.now();
    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);

    moveTo(issuedAt + WINDOW - MINUTE);
    expect(await blockers()).toEqual(['member_1']);
    await expectNotReady();

    moveTo(issuedAt + WINDOW);
    const status = dataOf(await ledgerStatus());
    expect(status.ready).toBe(true);
    expect(status.members.map((m) => [m.capture, m.blocking])).toEqual([
      ['signed', false],
      ['deemed', false],
    ]);
    expect((await ledger()).status).toBe(200);
  });

  test('a member without a capture blocks only until 60 hours after the month ended', async () => {
    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);
    dataOf(await sign());

    moveTo(MISSING_DEADLINE - MINUTE);
    expect(await blockers()).toEqual(['manager_1']);
    await expectNotReady();

    moveTo(MISSING_DEADLINE);
    const status = dataOf(await ledgerStatus());
    expect(status).toMatchObject({ ready: true, missingDeadline: iso(MISSING_DEADLINE) });
    expect(status.members.map((m) => [m.nickname, m.capture, m.blocking])).toEqual([
      ['manager_1', 'none', false],
      ['member_1', 'signed', false],
    ]);
    // 캡처가 없는 사람도 장부에는 그대로 들어간다.
    expect(dataOf(await ledger())).toMatchObject({ includedCount: 2 });
  });

  test('a capture that arrives after the missing-capture deadline can be signed and raises the badge but does not block', async () => {
    moveTo(MISSING_DEADLINE + HOUR);
    expect(dataOf(await ledgerStatus())).toMatchObject({ ready: true });

    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);

    const status = dataOf(await ledgerStatus());
    expect(status.ready).toBe(true);
    expect(status.members.map((m) => [m.nickname, m.capture, m.blocking])).toEqual([
      ['manager_1', 'none', false],
      ['member_1', 'unsigned', false],
    ]);
    expect((await ledger()).status).toBe(200);
    expect(await badge()).toBe(true);
    expect(dataOf(await sign()).capture).toMatchObject({ status: 'signed' });
    expect(await badge()).toBe(false);
  });

  test('a capture issued exactly at the missing-capture deadline does not block', async () => {
    moveTo(MISSING_DEADLINE);
    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);

    expect(await blockers()).toEqual([]);
  });

  test('a verified member without a balance is excluded and does not block; an unverified one is not listed', async () => {
    const pending = await signupAndJoin(team.ctx, 'U0000CCCC', 'pending_1', team.code, team.manager.token);
    await verifyCard(team.ctx, pending.token, '7777');
    await signupAndJoin(team.ctx, 'U0000DDDD', 'unverified_1', team.code, team.manager.token);
    await uploadCapture(team.ctx, team.member.token, MONTH, PNG_A);
    await uploadCapture(team.ctx, team.manager.token, MONTH, PNG_A);
    dataOf(await sign());
    dataOf(await sign(team.manager.token));

    const status = dataOf(await ledgerStatus());

    expect(status).toMatchObject({ ready: true, excludedNicknames: ['pending_1'] });
    expect(status.members.map((m) => m.nickname)).toEqual(['manager_1', 'member_1']);
    expect(dataOf(await ledger())).toMatchObject({ includedCount: 2, excludedNicknames: ['pending_1'] });

    // 잔액을 기입하면 그 사람도 장부에 들어가고, 캡처가 없으니 기한까지 다시 막힌다.
    await setPrevBalance(team.ctx, team.manager.token, pending.user.id, 0);
    expect(dataOf(await ledgerStatus())).toMatchObject({ ready: false, excludedNicknames: [] });
    expect(await blockers()).toEqual(['pending_1']);
    await expectNotReady();
  });

  test('a team with nobody to put in the ledger is not ready, even after every deadline', async () => {
    team.ctx.db.prepare('DELETE FROM welfare_prev_balances').run();
    moveTo(MISSING_DEADLINE + WINDOW);

    expect(dataOf(await ledgerStatus())).toEqual({
      month: MONTH,
      ready: false,
      missingDeadline: iso(MISSING_DEADLINE),
      members: [],
      excludedNicknames: ['manager_1', 'member_1'],
    });
    await expectNotReady();
  });

  test('the current month is not downloadable, even when everyone already has a signed capture', async () => {
    team.ctx.db
      .prepare(
        `INSERT INTO welfare_captures (user_id, team_id, month, file_path, width, height, created_at, signed_at)
         SELECT user_id, team_id, '2026-06', 'x.png', 1, 1, 1, 1 FROM welfare_accounts`,
      )
      .run();

    const status = dataOf(await ledgerStatus('2026-06'));

    expect(status).toMatchObject({ month: '2026-06', ready: false, missingDeadline: iso(kst(2026, 7, 1, 0, 0) + WINDOW) });
    expect(status.members.map((m) => m.blocking)).toEqual([false, false]);
    await expectNotReady('2026-06');

    // 달이 끝나는 순간 열린다.
    moveTo(kst(2026, 7, 1, 0, 0) - MINUTE);
    await expectNotReady('2026-06');
    moveTo(kst(2026, 7, 1, 0, 0));
    expect((await ledger('2026-06')).status).toBe(200);
  });

  test('the status is for the welfare manager only and validates the month', async () => {
    expect(errorCodeOf(await ledgerStatus(MONTH, team.member.token))).toBe('FORBIDDEN');
    expect(errorCodeOf(await ledgerStatus('2026-13'))).toBe('VALIDATION');
    expect(errorCodeOf(await ledgerStatus('2024-12'))).toBe('VALIDATION');
    expect(errorCodeOf(await ledgerStatus('2026-07'))).toBe('VALIDATION');
  });
});
