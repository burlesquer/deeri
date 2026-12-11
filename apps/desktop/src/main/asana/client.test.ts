import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAsanaClient, type FetchLike } from './client';

const TOKEN = '2/1203/secret-token-value';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('createAsanaClient', () => {
  let stderr: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });
  const logged = (): string => stderr.mock.calls.map((call: unknown[]) => String(call[0])).join('');

  it('sends the token only as a bearer header, to the Asana API', async () => {
    const fetchFn = vi.fn<FetchLike>(async () => json({ data: { gid: '1' } }));
    const client = createAsanaClient(fetchFn);

    const result = await client.request({ token: TOKEN, method: 'GET', path: '/users/me', query: { opt_fields: 'name' } });

    expect(result).toEqual({ ok: true, data: { gid: '1' } });
    const [url, init] = fetchFn.mock.calls[0] ?? ['', {}];
    expect(url).toBe('https://app.asana.com/api/1.0/users/me?opt_fields=name');
    expect(url).not.toContain(TOKEN);
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${TOKEN}`);
    expect(init.body).toBeUndefined();
  });

  it('wraps a body in the data envelope', async () => {
    const fetchFn = vi.fn<FetchLike>(async () => json({ data: {} }));

    await createAsanaClient(fetchFn).request({ token: TOKEN, method: 'POST', path: '/tasks', body: { name: 'x' } });

    const init = fetchFn.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ data: { name: 'x' } });
  });

  it.each([
    [401, 'ASANA_TOKEN_INVALID'],
    [403, 'ASANA_FORBIDDEN'],
    [404, 'ASANA_FORBIDDEN'],
    [429, 'ASANA_UNAVAILABLE'],
    [500, 'ASANA_UNAVAILABLE'],
  ])('maps HTTP %i to %s without logging the token', async (status, code) => {
    const fetchFn: FetchLike = async () => json({ errors: [{ message: `echo ${TOKEN}` }] }, status);

    const result = await createAsanaClient(fetchFn).request({ token: TOKEN, method: 'GET', path: '/users/me' });

    expect(result.ok ? null : result.error.code).toBe(code);
    expect(logged()).not.toContain(TOKEN);
    expect(logged()).toContain(String(status));
  });

  it('logs the reason Asana gave, so a refused booking can be diagnosed', async () => {
    const fetchFn: FetchLike = async () => json({ errors: [{ message: 'start_at: Not a valid date' }, { help: 'x' }] }, 400);

    const result = await createAsanaClient(fetchFn).request({ token: TOKEN, method: 'POST', path: '/tasks', body: {} });

    expect(result.ok ? null : result.error.code).toBe('ASANA_UNAVAILABLE');
    expect(logged()).toContain('POST /tasks → 400 start_at: Not a valid date');
  });

  it('reports a network failure without leaking the error message', async () => {
    const fetchFn: FetchLike = async () => {
      throw new Error(`connect failed for Bearer ${TOKEN}`);
    };

    const result = await createAsanaClient(fetchFn).request({ token: TOKEN, method: 'GET', path: '/users/me' });

    expect(result.ok ? null : result.error.code).toBe('NETWORK');
    expect(logged()).not.toContain(TOKEN);
  });

  it('refuses a response that is not an object', async () => {
    const result = await createAsanaClient(async () => json('nope')).request({ token: TOKEN, method: 'GET', path: '/x' });

    expect(result.ok ? null : result.error.code).toBe('ASANA_UNAVAILABLE');
  });

  it('follows pages until there is no next page', async () => {
    const fetchFn = vi.fn<FetchLike>(async (url) =>
      url.includes('offset=p2')
        ? json({ data: [{ gid: '3' }], next_page: null })
        : json({ data: [{ gid: '1' }, { gid: '2' }], next_page: { offset: 'p2' } }),
    );

    const result = await createAsanaClient(fetchFn).list({ token: TOKEN, path: '/projects/1/tasks', query: { a: 'b' } });

    expect(result).toEqual({ ok: true, data: [{ gid: '1' }, { gid: '2' }, { gid: '3' }] });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[0]?.[0]).toContain('limit=100');
    expect(fetchFn.mock.calls[0]?.[0]).toContain('a=b');
  });

  it('fails rather than return a truncated list, and fails on a list that is not an array', async () => {
    const endless = vi.fn<FetchLike>(async () => json({ data: [{ gid: '1' }], next_page: { offset: 'again' } }));
    const capped = await createAsanaClient(endless).list({ token: TOKEN, path: '/x' });
    expect(capped.ok ? null : capped.error.code).toBe('ASANA_UNAVAILABLE');
    expect(endless).toHaveBeenCalledTimes(20);

    const broken = await createAsanaClient(async () => json({ data: {} })).list({ token: TOKEN, path: '/x' });
    expect(broken.ok ? null : broken.error.code).toBe('ASANA_UNAVAILABLE');
  });

  it('passes a failure in the middle of a list through', async () => {
    const result = await createAsanaClient(async () => json({}, 401)).list({ token: TOKEN, path: '/x' });

    expect(result.ok ? null : result.error.code).toBe('ASANA_TOKEN_INVALID');
  });
});
