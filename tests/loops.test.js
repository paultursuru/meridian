import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { retracedShare, pickLoops, buildLoops } from '../src/lib/loops.js';

const LAUSANNE = { lat: 46.5171, lng: 6.6331 };

// A rectangle walked back to its corner. 0.001° is about 77 m east, 111 m north.
function block(width, height, lng = 6.63, lat = 46.52) {
  return [[lng, lat], [lng + width, lat], [lng + width, lat + height], [lng, lat + height], [lng, lat]];
}
const thereAndBack = [[6.63, 46.52], [6.64, 46.52], [6.63, 46.52]];
const loop = (minutes, coordinates) => ({ duration: minutes * 60, distance: minutes * 80, geometry: { coordinates } });

describe('retracedShare', () => {
  it('is 0 around a block, whose two ends meet', () => {
    expect(retracedShare(block(0.005, 0.003))).toBe(0);
  });

  it('is nearly everything on a there-and-back', () => {
    expect(retracedShare(thereAndBack)).toBeGreaterThan(0.85);
  });

  it('sees the other pavement of the same street', () => {
    const otherSide = [[6.63, 46.52], [6.64, 46.52], [6.64, 46.52009], [6.63, 46.52009]];
    expect(retracedShare(otherSide)).toBeGreaterThan(0.85);
  });

  it('counts only the side street of a loop with a spur', () => {
    const [a, b, ...rest] = block(0.005, 0.003);
    const share = retracedShare([a, b, [b[0] + 0.003, b[1]], b, ...rest]);
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.4);
  });

  it('is 0 without any length', () => {
    expect(retracedShare([[6.63, 46.52]])).toBe(0);
  });
});

describe('pickLoops', () => {
  const north = block(0.005, 0.003);
  const south = block(0.005, -0.003);

  it('drops loops far from the requested duration', () => {
    const good = loop(16, north);
    expect(pickLoops([good, loop(24, south)], 15)).toEqual([good]);
  });

  it('drops a there-and-back of the right duration', () => {
    const good = loop(18, north);
    expect(pickLoops([loop(15, thereAndBack), good], 15)).toEqual([good]);
  });

  it('drops the same loop found twice', () => {
    expect(pickLoops([loop(15, north), loop(15, north), loop(16, south)], 15)).toHaveLength(2);
  });

  it('allows two minutes either way on a short loop', () => {
    expect(pickLoops([loop(7, north), loop(3, south)], 5)).toHaveLength(2);
  });

  it('falls back to the closest duration when nothing qualifies', () => {
    const closest = loop(22, north);
    expect(pickLoops([loop(30, south), closest], 15)).toEqual([closest]);
  });

  it('falls back to a longer loop rather than a there-and-back', () => {
    const longer = loop(22, north);
    expect(pickLoops([loop(11, thereAndBack), longer], 15)).toEqual([longer]);
  });

  it('returns nothing for nothing', () => {
    expect(pickLoops([], 15)).toEqual([]);
  });
});

describe('buildLoops', () => {
  // onStatus gets a translated text; the vitest environment is 'node'.
  beforeAll(() => { globalThis.document = { documentElement: { lang: 'fr' } }; });
  afterEach(() => { vi.unstubAllGlobals(); });

  // answer(body) returns a status, or the coordinates of a loop.
  function mockOrs(answer) {
    const bodies = [];
    vi.stubGlobal('fetch', async (_url, init) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      const res = answer(body);
      if (typeof res === 'number') return { ok: false, status: res, json: async () => ({}) };
      const feature = { geometry: { coordinates: res }, properties: { summary: { distance: 1250, duration: 900 } } };
      return { ok: true, status: 200, json: async () => ({ features: [feature] }) };
    });
    return bodies;
  }
  const seedOf = (body) => body.options.round_trip.seed;

  it('asks for five different loops from the start alone', async () => {
    const bodies = mockOrs(() => block(0.005, 0.003));
    await buildLoops(LAUSANNE, 15, () => {});
    expect(bodies).toHaveLength(5);
    expect(new Set(bodies.map(seedOf)).size).toBe(5);
    expect(bodies.every(b => b.coordinates.length === 1)).toBe(true);
    // 15 minutes at 5 km/h, then shorter.
    expect(bodies.map(b => b.options.round_trip.length)).toEqual([1250, 1125, 1000, 813, 625]);
  });

  it('makes do with the loops that arrived', async () => {
    mockOrs(body => (seedOf(body) === 3 ? block(0.005, 0.003) : 400));
    expect(await buildLoops(LAUSANNE, 15, () => {})).toHaveLength(1);
  });

  it('reports the failure when none arrived', async () => {
    mockOrs(() => 404);
    await expect(buildLoops(LAUSANNE, 15, () => {})).rejects.toMatchObject({ code: 'ROUTE_FAILED', status: 404 });
  });
});
