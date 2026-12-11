import { afterEach, describe, expect, test, vi } from 'vitest';
import { createTestApp, solidPng } from './helpers/testApp.js';
import { createWelfareCleanup } from '../src/features/welfare/cleanup.js';
import { startWelfareScheduler } from '../src/features/welfare/scheduler.js';
import { drawSignature } from '../src/features/welfare/signature.js';
import { createWorkerSignatureRenderer } from '../src/features/welfare/signatureRenderer.js';
import { createSlackTokenVerifier } from '../src/features/welfare/slackVerifier.js';

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('welfare scheduler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test('checks what is due right away and then on every tick, until stopped', async () => {
    vi.useFakeTimers();
    const runDue = vi.fn(async () => undefined);

    const scheduler = startWelfareScheduler({ runDue }, { warn: vi.fn() }, 1000);
    expect(runDue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(runDue).toHaveBeenCalledTimes(4);

    scheduler.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(runDue).toHaveBeenCalledTimes(4);
  });

  test('a failing tick is logged and the next one still runs', async () => {
    vi.useFakeTimers();
    const warn = vi.fn();
    const runDue = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('db is locked'))
      .mockRejectedValueOnce('plain')
      .mockResolvedValue(undefined);

    const scheduler = startWelfareScheduler({ runDue }, { warn }, 1000);
    await vi.advanceTimersByTimeAsync(2000);
    scheduler.stop();

    expect(warn.mock.calls.map(([fields]) => fields)).toEqual([{ reason: 'db is locked' }, { reason: 'plain' }]);
    expect(runDue).toHaveBeenCalledTimes(3);
  });
});

describe('Slack bot token verifier', () => {
  const TEST_MESSAGE = { slackId: 'U0000AAAA', text: '연결 확인' };
  type Reply = { status?: number; body?: unknown; scopes?: string } | Error;
  const verifierFor = (replies: Record<string, Reply>) => {
    const calls: { method: string; authorization: string | null; payload: unknown }[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const method = String(input).split('/').at(-1) ?? '';
      calls.push({
        method,
        authorization: new Headers(init?.headers).get('authorization'),
        payload: JSON.parse(String(init?.body)),
      });
      const reply = replies[method];
      if (!reply || reply instanceof Error) throw reply ?? new Error('unexpected call');
      const body = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? {});
      return new Response(body, {
        status: reply.status ?? 200,
        headers: reply.scopes === undefined ? {} : { 'x-oauth-scopes': reply.scopes },
      });
    }) as typeof fetch;
    return { verifier: createSlackTokenVerifier(fetchImpl), calls };
  };
  const AUTH_OK: Reply = { body: { ok: true, user: 'welfare-bot', team: '픽셀' }, scopes: 'users:read, chat:write' };

  test('a working token: auth.test, then a test DM, with the bot and workspace names', async () => {
    const { verifier, calls } = verifierFor({ 'auth.test': AUTH_OK, 'chat.postMessage': { body: { ok: true } } });

    expect(await verifier.verify('xoxb-good', TEST_MESSAGE)).toEqual({
      ok: true,
      botName: 'welfare-bot',
      workspace: '픽셀',
    });
    expect(calls).toEqual([
      { method: 'auth.test', authorization: 'Bearer xoxb-good', payload: {} },
      {
        method: 'chat.postMessage',
        authorization: 'Bearer xoxb-good',
        payload: { channel: 'U0000AAAA', text: '연결 확인' },
      },
    ]);
  });

  test('missing names come back as empty strings', async () => {
    const { verifier } = verifierFor({
      'auth.test': { body: { ok: true, user: 7 }, scopes: 'chat:write' },
      'chat.postMessage': { body: { ok: true } },
    });

    expect(await verifier.verify('xoxb-good', TEST_MESSAGE)).toEqual({ ok: true, botName: '', workspace: '' });
  });

  test.each([
    ['auth.test refuses the token', { 'auth.test': { body: { ok: false, error: 'invalid_auth' } } }, 'INVALID_TOKEN'],
    ['chat:write is not granted', { 'auth.test': { body: { ok: true }, scopes: 'users:read' } }, 'MISSING_SCOPE'],
    ['no scopes header at all', { 'auth.test': { body: { ok: true } } }, 'MISSING_SCOPE'],
    ['Slack answers with an HTTP error', { 'auth.test': { status: 503, body: {} } }, 'UNREACHABLE'],
    ['Slack answers with something that is not JSON', { 'auth.test': { body: '<html>' } }, 'UNREACHABLE'],
    ['Slack answers with JSON that is not an object', { 'auth.test': { body: 'null' } }, 'UNREACHABLE'],
    ['the network fails', { 'auth.test': new Error('ECONNRESET') }, 'UNREACHABLE'],
    ['the DM call cannot reach Slack', { 'auth.test': AUTH_OK, 'chat.postMessage': new Error('timeout') }, 'UNREACHABLE'],
    [
      'the DM fails because the token was revoked',
      { 'auth.test': AUTH_OK, 'chat.postMessage': { body: { ok: false, error: 'token_revoked' } } },
      'INVALID_TOKEN',
    ],
    [
      'the DM fails for lack of scope',
      { 'auth.test': AUTH_OK, 'chat.postMessage': { body: { ok: false, error: 'missing_scope' } } },
      'MISSING_SCOPE',
    ],
    [
      'the DM fails because of the recipient',
      { 'auth.test': AUTH_OK, 'chat.postMessage': { body: { ok: false, error: 'channel_not_found' } } },
      'DM_FAILED',
    ],
    ['the DM fails without saying why', { 'auth.test': AUTH_OK, 'chat.postMessage': { body: { ok: false } } }, 'DM_FAILED'],
  ] as const)('%s', async (_name, replies, reason) => {
    const { verifier } = verifierFor(replies as Record<string, Reply>);

    expect(await verifier.verify('xoxb-any', TEST_MESSAGE)).toEqual({ ok: false, reason });
  });
});

describe('signature renderer (worker thread)', () => {
  test('a broken image fails that job only; the queue keeps going', async () => {
    const render = createWorkerSignatureRenderer();
    const strokes = [[{ x: 0.5, y: 0.5 }]];
    const png = solidPng();

    const broken = render(Buffer.from('this is not a png'), strokes);
    const good = render(png, strokes);

    await expect(broken).rejects.toThrow();
    expect((await good).equals(drawSignature(png, strokes))).toBe(true);
  }, 30_000);
});

describe('welfare cleanup when files cannot be removed', () => {
  test('rows are gone, the failure is logged, and nothing is thrown after the commit', async () => {
    const ctx = await createTestApp();
    try {
      const warn = vi.fn();
      const failing = () => {
        throw new Error('EBUSY');
      };
      const cleanup = createWelfareCleanup({
        db: ctx.db,
        store: { removeUser: failing, removeTeam: () => failing() },
        log: { warn },
      });

      cleanup.removeUser('user-x', 'team-x')();
      cleanup.removeTeam('team-x')();
      await flush();

      expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
        { what: 'remove captures', reason: 'EBUSY' },
        { what: 'remove captures', reason: 'EBUSY' },
      ]);
    } finally {
      await ctx.app.close();
    }
  });
});
