import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { buildRoutesVia } from '../src/lib/via.js';

const START = { lat: 46.52, lng: 6.60 };
const VIA   = { lat: 46.52, lng: 6.62 };
const END   = { lat: 46.52, lng: 6.64 };

// A way between two points that bulges north by `bulge` degrees.
function feature([lng1, lat1], [lng2, lat2], bulge, { duration = 1000, climb = 0 } = {}) {
  return {
    geometry: { type: 'LineString', coordinates: [
      [lng1, lat1, 400], [lng1, lat1 + bulge, 400 + climb], [lng2, lat2 + bulge, 400 + climb], [lng2, lat2, 400 + climb],
    ] },
    properties: { summary: { distance: 1500, duration } },
  };
}

// answer(from, to, call) gives the features for each leg asked for.
let calls;
function mockOrs(answer) {
  calls = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const features = answer(...body.coordinates, calls.length - 1);
    return features ? { ok: true, status: 200, json: async () => ({ features }) } : { ok: false, status: 404 };
  };
}
const ways = (...bulges) => (from, to) => bulges.map(b => feature(from, to, b));

beforeAll(() => { globalThis.document = { documentElement: { lang: 'fr' } }; });
afterEach(() => { delete globalThis.fetch; });

const build = (start = START, via = VIA, end = END) => buildRoutesVia(start, via, end, () => {});

describe('buildRoutesVia', () => {
  it('pairs every way to the point with every way on from it, in two calls', async () => {
    mockOrs(ways(0, 0.003, 0.006));
    const routes = await build();
    expect(routes).toHaveLength(9);
    expect(calls.map(c => c.coordinates)).toEqual([
      [[START.lng, START.lat], [VIA.lng, VIA.lat]],
      [[VIA.lng, VIA.lat], [END.lng, END.lat]],
    ]);
  });

  it('adds up the two legs, climb included once, and passes the point once', async () => {
    mockOrs((from, to, call) => [feature(from, to, 0.003, { duration: 600 + call, climb: call ? 0 : 50 })]);
    const [rt] = await build();
    expect(rt.distance).toBe(3000);
    expect(rt.elevation).toEqual({ up: 50, down: 0 });
    expect(rt.duration).toBe(600 + 601 + 120);
    const atPoint = rt.geometry.coordinates.filter(([lng, lat]) => lng === VIA.lng && lat === VIA.lat);
    expect(atPoint).toHaveLength(1);
    expect(rt.geometry.coordinates).toHaveLength(7);
  });

  it('keeps the choice left on a short leg next to a long one', async () => {
    mockOrs((from, to, call) => (call ? ways(0, 0.001)(from, to) : ways(0)(from, to)));
    expect(await build(START, VIA, { lat: 46.52, lng: 6.621 })).toHaveLength(2);
  });

  it('drops the same way found twice on a leg', async () => {
    mockOrs(ways(0, 0));
    expect(await build()).toHaveLength(1);
  });

  it('comes back by other streets when the walk ends where it starts', async () => {
    mockOrs(ways(0, 0.003));
    const routes = await build(START, VIA, START);
    expect(routes).toHaveLength(2);
    for (const { legs } of routes) {
      expect(legs[0].geometry.coordinates[1][1]).not.toBe(legs[1].geometry.coordinates[1][1]);
    }
  });

  it('takes the same street back when it is the only way', async () => {
    mockOrs(ways(0));
    expect(await build(START, VIA, START)).toHaveLength(1);
  });

  it('fails when one leg does', async () => {
    mockOrs((from, to, call) => (call ? null : ways(0)(from, to)));
    await expect(build()).rejects.toMatchObject({ code: 'ROUTE_FAILED' });
  });

  it('finds nothing when one leg is empty', async () => {
    mockOrs((from, to, call) => (call ? [] : ways(0)(from, to)));
    expect(await build()).toEqual([]);
  });

  it('refuses a point far away without spending a call', async () => {
    mockOrs(ways(0));
    await expect(build(START, { lat: 49.5, lng: 6.62 })).rejects.toMatchObject({ code: 'TOO_FAR' });
    expect(calls).toHaveLength(0);
  });
});
