import { describe, it, expect, afterEach, vi } from 'vitest';
import worker from '../ors-proxy/src/index.js';

const ROUTE = '{"features":[{"type":"Feature"}]}';

async function route(upstreamBody, { status = 200 } = {}) {
  vi.stubGlobal('fetch', async () => new Response(upstreamBody, { status }));
  const put = vi.fn(async () => {});
  const request = new Request('https://ors-proxy.test/', {
    method: 'POST',
    headers: { Origin: 'https://meridian-way.ch' },
    body: '{"coordinates":[[6.63,46.52],[6.64,46.53]]}',
  });
  const res = await worker.fetch(request, { ORS_KEY: 'key', ORS_CACHE: { get: async () => null, put } });
  return { res, put };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('ors-proxy logs', () => {
  it('records a failure by its status, without the answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await route('{"error":"point 46.52,6.63 not routable"}', { status: 404 });
    expect(warn.mock.calls).toEqual([['ors-proxy: ORS failed', 404]]);
  });

  it('reports an ORS that never answers', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const upstream = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal('fetch', upstream);
    worker.fetch(new Request('https://ors-proxy.test/', {
      method: 'POST', headers: { Origin: 'https://meridian-way.ch' }, body: '{}',
    }), { ORS_KEY: 'key', ORS_CACHE: { get: async () => null } });
    // The body is hashed before ORS is called, outside the fake clock.
    await vi.waitFor(() => expect(upstream).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(6000);
    expect(warn).toHaveBeenCalledWith('ors-proxy: no answer from ORS after 6 s');
  });

  it('stays quiet when all goes well', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await route(ROUTE);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('ors-proxy cache', () => {
  it('keeps an answer that has routes', async () => {
    const { res, put } = await route(ROUTE);
    expect(put).toHaveBeenCalledOnce();
    expect(res.headers.get('Cache-Control')).toContain('max-age');
  });

  it.each([
    ['an HTML maintenance page', '<html>Down for maintenance</html>'],
    ['JSON without features', '{"error":"maintenance"}'],
    ['an empty route list', '{"features":[]}'],
  ])('keeps nothing of %s served as a 200', async (_, body) => {
    const { res, put } = await route(body);
    expect(put).not.toHaveBeenCalled();
    expect(res.headers.get('Cache-Control')).toBeNull();
    expect(await res.text()).toBe(body);
  });

  it('keeps nothing of an error status', async () => {
    const { res, put } = await route(ROUTE, { status: 503 });
    expect(res.status).toBe(503);
    expect(put).not.toHaveBeenCalled();
  });
});
