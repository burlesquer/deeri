import { describe, expect, test, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { hashPassword, randomDigits, verifyPassword } from '../src/lib/crypto.js';
import {
  createSender,
  DevSender,
  SlackSender,
  type SenderLogger,
} from '../src/features/verification/sender.js';
import { createNotifier } from '../src/features/teams/notifier.js';

const silentLog: SenderLogger = { info: () => undefined };
const message = { slackId: 'U0000AAAA', code: '123456', purpose: 'signup' as const };

type FetchArgs = Parameters<typeof fetch>;

describe('loadConfig', () => {
  const DEV = { ALLOW_DEV_SENDER: '1' };

  test('applies defaults and treats empty strings as unset', () => {
    const config = loadConfig({ ...DEV, SLACK_BOT_TOKEN: '', PORT: '' });

    expect(config).toEqual({
      nodeEnv: 'development',
      port: 8787,
      host: '127.0.0.1',
      databasePath: './data/deeri.sqlite',
      slackBotToken: undefined,
      devSenderEnabled: true,
      welfareSecretKey: undefined,
      trustProxy: false,
      holidayApiKey: undefined,
    });
    expect(loadConfig({ ...DEV, HOLIDAY_API_KEY: ' key ' }).holidayApiKey).toBe('key');
  });

  test('trusts the reverse proxy only when TRUST_PROXY=1', () => {
    expect(loadConfig({ ...DEV, TRUST_PROXY: '1' }).trustProxy).toBe(true);
    expect(loadConfig({ ...DEV, TRUST_PROXY: '0' }).trustProxy).toBe(false);
    expect(() => loadConfig({ ...DEV, TRUST_PROXY: 'yes' })).toThrow(/TRUST_PROXY/);
  });

  test('reads overrides', () => {
    const config = loadConfig({ PORT: '9000', HOST: '0.0.0.0', SLACK_BOT_TOKEN: 'xoxb-test' });

    expect(config).toMatchObject({
      port: 9000,
      host: '0.0.0.0',
      slackBotToken: 'xoxb-test',
      devSenderEnabled: false,
    });
  });

  test.each([{}, { SLACK_BOT_TOKEN: '' }, { SLACK_BOT_TOKEN: '   ' }, { ALLOW_DEV_SENDER: '0' }])(
    'refuses to start without a token unless the dev sender is opted into: %j',
    (env) => {
      expect(() => loadConfig(env)).toThrow(/SLACK_BOT_TOKEN[\s\S]*ALLOW_DEV_SENDER=1/);
    },
  );

  test('the refusal is explained in Korean as well', () => {
    expect(() => loadConfig({})).toThrow(/[가-힣]/);
  });

  test.each(['127.0.0.1', '::1', 'localhost'])('allows the dev sender on loopback %s', (HOST) => {
    expect(loadConfig({ ...DEV, HOST }).devSenderEnabled).toBe(true);
  });

  test.each(['0.0.0.0', '::', '192.168.0.10'])(
    'refuses the dev sender on non-loopback host %s',
    (HOST) => {
      expect(() => loadConfig({ ...DEV, HOST })).toThrow(/ALLOW_DEV_SENDER/);
    },
  );

  test('refuses the dev sender in production', () => {
    expect(() => loadConfig({ ...DEV, NODE_ENV: 'production' })).toThrow(/SLACK_BOT_TOKEN/);
  });

  test('a token always wins over the dev-sender flag', () => {
    const config = loadConfig({ ...DEV, SLACK_BOT_TOKEN: 'xoxb-test' });

    expect(config.devSenderEnabled).toBe(false);
    expect(createSender(config)).toBeInstanceOf(SlackSender);
  });

  test.each(['true', 'yes', '2'])('rejects ALLOW_DEV_SENDER=%s', (value) => {
    expect(() => loadConfig({ ALLOW_DEV_SENDER: value, SLACK_BOT_TOKEN: 'xoxb-test' })).toThrow(
      /ALLOW_DEV_SENDER/,
    );
  });

  test('fails on an invalid port', () => {
    expect(() => loadConfig({ ...DEV, PORT: 'abc' })).toThrow(/PORT/);
  });
});

describe('password hashing', () => {
  test('verifies the right password and rejects others, with a per-hash salt', async () => {
    const first = await hashPassword('correct-horse-9');
    const second = await hashPassword('correct-horse-9');

    expect(first).not.toBe(second);
    expect(await verifyPassword('correct-horse-9', first)).toBe(true);
    expect(await verifyPassword('correct-horse-8', first)).toBe(false);
  });

  test('a malformed stored hash never verifies', async () => {
    expect(await verifyPassword('anything', 'garbage')).toBe(false);
  });

  test('randomDigits keeps leading zeros', () => {
    for (let i = 0; i < 50; i += 1) expect(randomDigits(6)).toMatch(/^\d{6}$/);
  });
});

describe('senders', () => {
  test('createSender picks 슬랙 when a token exists, even if the dev flag is on', () => {
    const sender = createSender({ slackBotToken: 'xoxb-test', devSenderEnabled: true });

    expect(sender).toBeInstanceOf(SlackSender);
  });

  test('createSender uses the dev sender only when explicitly enabled', () => {
    expect(createSender({ slackBotToken: undefined, devSenderEnabled: true })).toBeInstanceOf(
      DevSender,
    );
    expect(() => createSender({ slackBotToken: undefined, devSenderEnabled: false })).toThrow(
      /ALLOW_DEV_SENDER/,
    );
  });

  test('DevSender logs the code and returns it as devCode', async () => {
    const info = vi.fn();

    const result = await new DevSender().send(message, { info });

    expect(result).toEqual({ devCode: '123456' });
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({ slackId: 'U0000AAAA', devCode: '123456' }),
      expect.any(String),
    );
  });

  test('SlackSender posts a DM with the bot token and returns no devCode', async () => {
    const fetchMock = vi.fn(
      async (..._args: FetchArgs) => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );

    const result = await new SlackSender('xoxb-test', fetchMock).send(message, silentLog);

    expect(result).toEqual({});
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://slack.com/api/chat.postMessage');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer xoxb-test');
    const body = JSON.parse(String(init?.body)) as { channel: string; text: string };
    expect(body.channel).toBe('U0000AAAA');
    expect(body.text).toContain('123456');
  });

  test('SlackSender throws when 슬랙 answers ok:false', async () => {
    const fetchMock = vi.fn(
      async (..._args: FetchArgs) =>
        new Response(JSON.stringify({ ok: false, error: 'channel_not_found' })),
    );

    await expect(new SlackSender('xoxb-test', fetchMock).send(message, silentLog)).rejects.toThrow(
      /channel_not_found/,
    );
  });

  test('SlackSender throws on HTTP errors and network failures', async () => {
    const http500 = vi.fn(async (..._args: FetchArgs) => new Response('oops', { status: 500 }));
    const network = vi.fn(async (..._args: FetchArgs): Promise<Response> => {
      throw new TypeError('fetch failed');
    });

    await expect(new SlackSender('xoxb-test', http500).send(message, silentLog)).rejects.toThrow();
    await expect(new SlackSender('xoxb-test', network).send(message, silentLog)).rejects.toThrow();
  });
});

describe('sender.notify', () => {
  test('SlackSender posts the text as a DM to the member', async () => {
    const fetchMock = vi.fn(
      async (..._args: FetchArgs) => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );

    await new SlackSender('xoxb-test', fetchMock).notify('U0000AAAA', '안녕하세요', silentLog);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://slack.com/api/chat.postMessage');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer xoxb-test');
    expect(JSON.parse(String(init?.body))).toEqual({ channel: 'U0000AAAA', text: '안녕하세요' });
  });

  test('SlackSender.notify throws when 슬랙 answers ok:false', async () => {
    const fetchMock = vi.fn(
      async (..._args: FetchArgs) => new Response(JSON.stringify({ ok: false, error: 'not_in_channel' })),
    );

    await expect(
      new SlackSender('xoxb-test', fetchMock).notify('U0000AAAA', 'hi', silentLog),
    ).rejects.toThrow(/not_in_channel/);
  });

  test('DevSender logs that a notification was skipped, never its body', async () => {
    const info = vi.fn();

    await new DevSender().notify('U0000AAAA', '2026-06-03 김밥천국 12,000원', { info });

    expect(info).toHaveBeenCalledWith({ slackId: 'U0000AAAA', length: 23 }, expect.any(String));
    expect(JSON.stringify(info.mock.calls)).not.toContain('김밥천국');
  });
});

describe('createNotifier (best effort)', () => {
  const makeLog = () => ({ info: vi.fn(), warn: vi.fn() });
  const senderWith = (notify: (slackId: string, text: string) => Promise<void>) => ({
    send: async () => ({}),
    notify,
  });
  const SECRET_TEXT = '비밀스러운 본문';

  test('passes the message to the sender and returns immediately', async () => {
    const log = makeLog();
    let release: () => void = () => undefined;
    const notify = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));

    const result = createNotifier(senderWith(notify), log).notify('U0000AAAA', 'hi');

    expect(result).toBeUndefined();
    expect(notify).toHaveBeenCalledWith('U0000AAAA', 'hi', log);
    release();
  });

  test('a rejected send is logged at warn without the message body and never throws', async () => {
    const log = makeLog();
    const notify = vi.fn(async () => {
      throw new Error('channel_not_found');
    });

    expect(() => createNotifier(senderWith(notify), log).notify('U0000AAAA', SECRET_TEXT)).not.toThrow();
    await vi.waitFor(() => expect(log.warn).toHaveBeenCalledTimes(1));

    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ slackId: 'U0000AAAA', reason: 'channel_not_found' }),
      expect.any(String),
    );
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain(SECRET_TEXT);
  });

  test('a sender that throws synchronously is handled the same way', async () => {
    const log = makeLog();
    const notify = vi.fn((): Promise<void> => {
      throw new Error('boom');
    });

    expect(() => createNotifier(senderWith(notify), log).notify('U0000AAAA', SECRET_TEXT)).not.toThrow();

    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain(SECRET_TEXT);
  });
});

describe('SlackSender under rate limiting', () => {
  const okResponse = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  const limited = (retryAfter?: string) =>
    new Response(JSON.stringify({ ok: false, error: 'ratelimited' }), {
      status: 429,
      ...(retryAfter === undefined ? {} : { headers: { 'retry-after': retryAfter } }),
    });
  /** 응답을 순서대로 돌려주는 fetch와, 기다린 시간을 기록만 하는 sleep */
  const setup = (...responses: (() => Response)[]) => {
    const fetchMock = vi.fn(async (..._args: FetchArgs) => (responses.shift() ?? okResponse)());
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
    };
    return { fetchMock, waits, sender: new SlackSender('xoxb-test', fetchMock, sleep) };
  };

  test('waits for Retry-After and then succeeds', async () => {
    const { sender, fetchMock, waits } = setup(() => limited('2'));

    await expect(sender.send(message, silentLog)).resolves.toEqual({});

    expect(waits).toEqual([2000]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('retries at most twice, then fails', async () => {
    const { sender, fetchMock, waits } = setup(
      () => limited('1'),
      () => limited('1'),
      () => limited('1'),
      okResponse,
    );

    await expect(sender.send(message, silentLog)).rejects.toThrow(/rate limit/i);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([1000, 1000]);
  });

  test('gives up without waiting when Retry-After alone exceeds the 10 s budget', async () => {
    const { sender, fetchMock, waits } = setup(() => limited('30'));

    await expect(sender.send(message, silentLog)).rejects.toThrow(/rate limit/i);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });

  test('the 10 s budget is for the total wait, not per retry', async () => {
    const { sender, fetchMock, waits } = setup(
      () => limited('6'),
      () => limited('6'),
    );

    await expect(sender.send(message, silentLog)).rejects.toThrow(/rate limit/i);

    expect(waits).toEqual([6000]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('exactly 10 s in total is still allowed', async () => {
    const { sender, waits } = setup(
      () => limited('4'),
      () => limited('6'),
    );

    await expect(sender.send(message, silentLog)).resolves.toEqual({});

    expect(waits).toEqual([4000, 6000]);
  });

  test('a missing or unreadable Retry-After falls back to 1 s', async () => {
    const { sender, waits } = setup(
      () => limited(),
      () => limited('soon'),
    );

    await sender.send(message, silentLog);

    expect(waits).toEqual([1000, 1000]);
  });

  test('ratelimited in the body of an HTTP 200 is treated the same way', async () => {
    const { sender, waits, fetchMock } = setup(
      () => new Response(JSON.stringify({ ok: false, error: 'ratelimited' }), { status: 200 }),
    );

    await sender.send(message, silentLog);

    expect(waits).toEqual([1000]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('other failures are not retried', async () => {
    const serverError = setup(() => new Response('oops', { status: 500 }));
    const refused = setup(
      () => new Response(JSON.stringify({ ok: false, error: 'channel_not_found' })),
    );

    await expect(serverError.sender.send(message, silentLog)).rejects.toThrow();
    await expect(refused.sender.send(message, silentLog)).rejects.toThrow(/channel_not_found/);

    expect(serverError.fetchMock).toHaveBeenCalledTimes(1);
    expect(refused.fetchMock).toHaveBeenCalledTimes(1);
    expect([...serverError.waits, ...refused.waits]).toEqual([]);
  });

  test('notify retries the same way', async () => {
    const { sender, waits, fetchMock } = setup(() => limited('3'));

    await sender.notify('U0000AAAA', 'hi', silentLog);

    expect(waits).toEqual([3000]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
