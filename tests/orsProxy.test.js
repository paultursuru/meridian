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

afterEach(() => vi.unstubAllGlobals());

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
