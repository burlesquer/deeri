import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { NETWORK_ERROR_MESSAGE } from '../../common/result';
import { createApiClient, type FetchLike } from './client';

const BASE_URL = 'http://127.0.0.1:8787';
const dataSchema = z.object({ value: z.number() });

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const success = (): Promise<Response> =>
  Promise.resolve(jsonResponse({ success: true, data: { value: 1 }, error: null }));

function setup(fetchFn: FetchLike, token: string | null = null) {
  const spy = vi.fn(fetchFn);
  const client = createApiClient({ baseUrl: BASE_URL, fetchFn: spy, getToken: () => token });
  return { client, spy };
}

describe('createApiClient', () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('sends nothing and reports a connection failure when the base URL was refused', async () => {
    const spy = vi.fn(success);
    const client = createApiClient({ baseUrl: null, fetchFn: spy, getToken: () => 'token' });

    const open = await client.request({ method: 'POST', path: '/auth/login', schema: dataSchema, body: { password: 'pw' } });
    const authed = await client.request({ method: 'GET', path: '/me', schema: dataSchema, auth: true });

    expect(spy).not.toHaveBeenCalled();
    expect(open).toEqual({ ok: false, error: { code: 'NETWORK', message: NETWORK_ERROR_MESSAGE } });
    expect(authed).toEqual(open);
  });

  it('adds the client header to every request when one is given, and none otherwise', async () => {
    const spy = vi.fn(success);
    const tagged = createApiClient({ baseUrl: BASE_URL, fetchFn: spy, getToken: () => null, clientHeader: '0.1.13; windows' });
    const plain = createApiClient({ baseUrl: BASE_URL, fetchFn: spy, getToken: () => null, clientHeader: null });

    await tagged.request({ method: 'GET', path: '/health', schema: dataSchema });
    await plain.request({ method: 'GET', path: '/health', schema: dataSchema });

    const calls = spy.mock.calls as unknown as [string, RequestInit][];
    const headersOf = (call: number): Record<string, string> => calls[call]?.[1].headers as Record<string, string>;
    expect(headersOf(0)['x-deeri-client']).toBe('0.1.13; windows');
    expect('x-deeri-client' in headersOf(1)).toBe(false);
  });

  it('returns the data of a success envelope', async () => {
    const { client } = setup(async () => jsonResponse({ success: true, data: { value: 7 }, error: null }));

    const result = await client.request({ method: 'GET', path: '/thing', schema: dataSchema });

    expect(result).toEqual({ ok: true, data: { value: 7 } });
  });

  it('sends a JSON body with a content-type header', async () => {
    const { client, spy } = setup(success);

    await client.request({ method: 'POST', path: '/thing', body: { a: 1 }, schema: dataSchema });

    const [url, init] = spy.mock.calls[0] ?? [];
    expect(url).toBe(`${BASE_URL}/thing`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers).toMatchObject({ 'content-type': 'application/json' });
    expect(init?.headers).not.toHaveProperty('authorization');
  });

  it('encodes query parameters', async () => {
    const { client, spy } = setup(success);

    await client.request({ method: 'GET', path: '/teams/search', query: { q: '디자인 팀&' }, schema: dataSchema });

    const url = new URL(String(spy.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/teams/search');
    expect(url.searchParams.get('q')).toBe('디자인 팀&');
    expect([...url.searchParams.keys()]).toEqual(['q']);
  });

  it('attaches the bearer token only to authenticated requests', async () => {
    const { client, spy } = setup(success, 'secret-token');

    await client.request({ method: 'GET', path: '/me', schema: dataSchema, auth: true });
    await client.request({ method: 'GET', path: '/public', schema: dataSchema });

    expect(spy.mock.calls[0]?.[1].headers).toMatchObject({ authorization: 'Bearer secret-token' });
    expect(spy.mock.calls[1]?.[1].headers).not.toHaveProperty('authorization');
  });

  it('fails with UNAUTHORIZED without calling the server when there is no token', async () => {
    const { client, spy } = setup(success);

    const result = await client.request({ method: 'GET', path: '/me', schema: dataSchema, auth: true });

    expect(result).toMatchObject({ ok: false, error: { code: 'UNAUTHORIZED' } });
    expect(spy).not.toHaveBeenCalled();
  });

  it('passes through the code and message of an error envelope', async () => {
    const error = { code: 'LOGIN_ID_TAKEN', message: '이미 사용 중인 아이디입니다.' };
    const { client } = setup(async () => jsonResponse({ success: false, data: null, error }, 409));

    const result = await client.request({ method: 'POST', path: '/auth/signup', body: {}, schema: dataSchema });

    expect(result).toEqual({ ok: false, error });
  });

  const failures: [string, FetchLike][] = [
    ['fetch rejects (server down)', () => Promise.reject(new TypeError('fetch failed'))],
    ['the body is not JSON', async () => new Response('<html>502</html>', { status: 502 })],
    ['the envelope is malformed', async () => jsonResponse({ hello: 'world' })],
    [
      'the error code is unknown',
      async () => jsonResponse({ success: false, data: null, error: { code: 'WHAT', message: 'x' } }),
    ],
    [
      'the data does not match the schema',
      async () => jsonResponse({ success: true, data: { value: 'nope' }, error: null }),
    ],
  ];

  it.each(failures)('maps to the network message when %s', async (_name, fetchFn) => {
    const { client } = setup(fetchFn);

    const result = await client.request({ method: 'GET', path: '/thing', schema: dataSchema });

    expect(result).toEqual({ ok: false, error: { code: 'NETWORK', message: NETWORK_ERROR_MESSAGE } });
  });

  it('aborts a request that exceeds the timeout', async () => {
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const client = createApiClient({ baseUrl: BASE_URL, fetchFn: hanging, getToken: () => null, timeoutMs: 20 });

    const result = await client.request({ method: 'GET', path: '/slow', schema: dataSchema });

    expect(result).toMatchObject({ ok: false, error: { code: 'NETWORK' } });
  });
});
