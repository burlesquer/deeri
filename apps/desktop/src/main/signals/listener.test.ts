import { describe, expect, it } from 'vitest';
import { createSignalListener, RETRY_FIRST_MS, RETRY_REFUSED_MS, splitLines, topicOf } from './listener';

describe('splitLines', () => {
  it('keeps an unfinished line for the next chunk', () => {
    expect(splitLines('a\n\nb')).toEqual({ lines: ['a', ''], rest: 'b' });
    expect(splitLines('a\r\n')).toEqual({ lines: ['a'], rest: '' });
  });
});

describe('topicOf', () => {
  it('reads a known topic and ignores everything else', () => {
    expect(topicOf('data: {"topic":"parking"}')).toBe('parking');
    expect(topicOf(': ping')).toBeNull();
    expect(topicOf('data: {"topic":"something-new"}')).toBeNull();
    expect(topicOf('data: {broken')).toBeNull();
    expect(topicOf('')).toBeNull();
  });
});

/** 손으로 흘려보내는 응답 본문 */
function stream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  const encoder = new TextEncoder();
  return {
    response: new Response(body, { status: 200 }),
    send: (text: string) => controller.enqueue(encoder.encode(text)),
    end: () => controller.close(),
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function world(responses: (() => Promise<Response>)[]) {
  const log: string[] = [];
  const timers: { run: () => void; ms: number }[] = [];
  const calls: { url: string; init: RequestInit }[] = [];
  let token: string | null = 'tok';
  const listener = createSignalListener({
    baseUrl: 'https://api.test',
    fetchFn: (url, init) => {
      calls.push({ url, init });
      const next = responses.shift();
      return next ? next() : Promise.reject(new Error('down'));
    },
    getToken: () => token,
    clientHeader: '1.0.0; windows',
    onSignal: (topic) => void log.push(topic),
    onReconnected: () => void log.push('reconnected'),
    setTimer: (run, ms) => {
      const timer = { run, ms };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => void timers.splice(timers.indexOf(timer as (typeof timers)[number]), 1),
  });
  return { listener, log, timers, calls, setToken: (next: string | null) => void (token = next) };
}

describe('createSignalListener', () => {
  it('connects with the session token once active and passes signals on', async () => {
    const first = stream();
    const w = world([() => Promise.resolve(first.response)]);

    w.listener.setActive(true);
    w.listener.setActive(true);
    await settle();
    first.send(': connected\n\ndata: {"topic":"team-');
    first.send('space"}\n\n: ping\n\ndata: {"topic":"support"}\n\n');
    await settle();

    expect(w.calls).toHaveLength(1);
    expect(w.calls[0]?.url).toBe('https://api.test/signals');
    expect(w.calls[0]?.init.headers).toMatchObject({ authorization: 'Bearer tok' });
    expect(w.log).toEqual(['team-space', 'support']);
  });

  it('does not connect without a token or an address', async () => {
    const w = world([]);
    w.setToken(null);
    w.listener.setActive(true);
    await settle();
    expect(w.calls).toHaveLength(0);

    const none = createSignalListener({ baseUrl: null, fetchFn: () => Promise.reject(new Error('no')), getToken: () => 't', onSignal: () => undefined, onReconnected: () => undefined });
    none.setActive(true);
  });

  it('retries with a growing wait, and says so when it is back', async () => {
    const first = stream();
    const second = stream();
    const w = world([() => Promise.resolve(first.response), () => Promise.reject(new Error('down')), () => Promise.resolve(second.response)]);

    w.listener.setActive(true);
    await settle();
    first.end();
    await settle();
    expect(w.timers.map((timer) => timer.ms)).toEqual([RETRY_FIRST_MS]);

    w.timers.shift()?.run();
    await settle();
    expect(w.timers.map((timer) => timer.ms)).toEqual([RETRY_FIRST_MS * 2]);

    w.timers.shift()?.run();
    await settle();
    expect(w.log).toEqual(['reconnected']);
    expect(w.timers).toHaveLength(0);
  });

  it('moves to the new account when the token changes without a logout', async () => {
    const first = stream();
    const second = stream();
    const w = world([() => Promise.resolve(first.response), () => Promise.resolve(second.response)]);
    w.listener.setActive(true);
    await settle();

    w.setToken('other');
    w.listener.setActive(true);
    await settle();

    expect((w.calls[0]?.init.signal as AbortSignal).aborted).toBe(true);
    expect(w.calls[1]?.init.headers).toMatchObject({ authorization: 'Bearer other' });
  });

  it('backs off as usual on a server error (a deploy), not for ten minutes', async () => {
    const w = world([() => Promise.resolve(new Response(null, { status: 502 }))]);
    w.listener.setActive(true);
    await settle();
    expect(w.timers.map((timer) => timer.ms)).toEqual([RETRY_FIRST_MS]);
  });

  it('stops on 401 and waits long when the server refuses', async () => {
    const unauthorized = world([() => Promise.resolve(new Response(null, { status: 401 }))]);
    unauthorized.listener.setActive(true);
    await settle();
    expect(unauthorized.timers).toHaveLength(0);

    const old = world([() => Promise.resolve(new Response(null, { status: 404 }))]);
    old.listener.setActive(true);
    await settle();
    expect(old.timers.map((timer) => timer.ms)).toEqual([RETRY_REFUSED_MS]);
  });

  it('hangs up on logout and ignores what the old connection still sends', async () => {
    const first = stream();
    const w = world([() => Promise.resolve(first.response)]);
    w.listener.setActive(true);
    await settle();

    w.listener.setActive(false);
    expect((w.calls[0]?.init.signal as AbortSignal).aborted).toBe(true);
    await settle();
    expect(w.timers).toHaveLength(0);
    expect(w.log).toEqual([]);
  });

  it('reconnects at once when asked (wake from sleep)', async () => {
    const first = stream();
    const second = stream();
    const w = world([() => Promise.resolve(first.response), () => Promise.resolve(second.response)]);
    w.listener.setActive(true);
    await settle();

    w.listener.reconnect();
    await settle();

    expect(w.calls).toHaveLength(2);
    expect(w.log).toEqual(['reconnected']);
    expect(w.timers).toHaveLength(0);
  });
});
