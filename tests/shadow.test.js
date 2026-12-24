import { describe, it, expect } from 'vitest';
import { scoreRoute, routeScorer, rankRoutes, routesAlike } from '../src/lib/shadow.js';

// --- Test geometry helpers --------------------------------------------------

const M_PER_DEG_LAT = 111000;
const mPerDegLng = (lat) => 111000 * Math.cos(lat * Math.PI / 180);

// A square building centred on (lat, lng), `halfM` metres to each side.
function squareBuilding(lat, lng, halfM, height) {
  const dLat = halfM / M_PER_DEG_LAT;
  const dLng = halfM / mPerDegLng(lat);
  const verts = [
    { lat: lat - dLat, lng: lng - dLng },
    { lat: lat - dLat, lng: lng + dLng },
    { lat: lat + dLat, lng: lng + dLng },
    { lat: lat + dLat, lng: lng - dLng },
  ];
  return { verts, centroid: { lat, lng }, radius: Math.sqrt(2) * halfM, height };
}

// A straight route between two [lng, lat] coordinate pairs.
const route = (a, b) => ({ geometry: { coordinates: [a, b] } });

// Sun due south (azimuth 180° → shadows fall north), 45° above horizon.
const SUN = { azDeg: 180, altDeg: 45 };
const CLAT = 46.5, CLNG = 6.6;

describe('scoreRoute — sun angle', () => {
  it('scores 0 and shades every segment at night', () => {
    const rt = route([CLNG, CLAT], [CLNG + 0.001, CLAT]);
    const res = scoreRoute(rt, [], [], { azDeg: 180, altDeg: -5 });
    expect(res.score).toBe(0);
    expect(res.segShade.every(s => s.shade)).toBe(true);
  });

  it('scores 1 in full sun with no obstacles', () => {
    const rt = route([CLNG, CLAT], [CLNG + 0.001, CLAT]);
    const res = scoreRoute(rt, [], [], SUN);
    expect(res.score).toBe(1);
  });
});

describe('scoreRoute — buildings', () => {
  it('fully shades a route running inside a building', () => {
    const building = squareBuilding(CLAT, CLNG, 40, 10);
    // Short route entirely within the 80 m-wide footprint.
    const rt = route([CLNG - 0.0001, CLAT], [CLNG + 0.0001, CLAT]);
    const res = scoreRoute(rt, [building], [], SUN);
    expect(res.score).toBe(0);
  });

  it('partially shades a route that is half under a building', () => {
    const building = squareBuilding(CLAT, CLNG, 20, 10);
    // First half inside the footprint, second half well clear of it (~150 m east).
    const rt = {
      geometry: {
        coordinates: [
          [CLNG, CLAT],
          [CLNG + 0.0002, CLAT],   // still around the building
          [CLNG + 0.003, CLAT],    // out in the open
        ],
      },
    };
    const res = scoreRoute(rt, [building], [], SUN);
    expect(res.score).toBeGreaterThan(0);
    expect(res.score).toBeLessThan(1);
    const shades = res.segShade.map(s => s.shade);
    expect(shades).toContain(true);
    expect(shades).toContain(false);
  });
});

describe('scoreRoute — trees and seasons', () => {
  // Sun at 45° → shadow length == tree height. Sun due south → shadow falls north.
  // A point one shadow-length north of the trunk sits in the tree's shadow.
  const tree = { lat: CLAT, lng: CLNG, height: 10, crownRadius: 4, isDeciduous: true };
  const shadedLat = CLAT + 10 / M_PER_DEG_LAT; // 10 m north of the trunk
  const rt = route([CLNG, shadedLat - 0.000005], [CLNG, shadedLat + 0.000005]);

  it('shades the route under a deciduous tree in summer (full canopy)', () => {
    const res = scoreRoute(rt, [], [tree], SUN, 1.0);
    expect(res.score).toBeLessThan(0.1);
  });

  it('lets sun through the same tree in winter (bare branches)', () => {
    const res = scoreRoute(rt, [], [tree], SUN, 0.05);
    expect(res.score).toBeGreaterThan(0.9);
  });
});

describe('scoreRoute — forests', () => {
  // A square forest centred on (lat, lng), `halfM` metres to each side.
  function squareForest(lat, lng, halfM, { height = 15, isDeciduous = false } = {}) {
    const dLat = halfM / M_PER_DEG_LAT;
    const dLng = halfM / mPerDegLng(lat);
    const verts = [
      { lat: lat - dLat, lng: lng - dLng },
      { lat: lat - dLat, lng: lng + dLng },
      { lat: lat + dLat, lng: lng + dLng },
      { lat: lat + dLat, lng: lng - dLng },
    ];
    return {
      verts,
      bbox: { s: lat - dLat, w: lng - dLng, n: lat + dLat, e: lng + dLng },
      height,
      isDeciduous,
    };
  }

  it('shades a route running deep inside an evergreen forest', () => {
    const forest = squareForest(CLAT, CLNG, 200);
    const rt = route([CLNG - 0.0001, CLAT], [CLNG + 0.0001, CLAT]);
    const res = scoreRoute(rt, [], [], SUN, 1.0, [forest]);
    expect(res.score).toBeLessThan(0.2);
    expect(res.segShade.every(s => s.shade)).toBe(true);
  });

  it('keeps the sun-side edge of a forest sunny', () => {
    const forest = squareForest(CLAT, CLNG, 200);
    // Sun due south → the canopy shadow falls north. A route just south of the
    // forest (sun side) is in full sun.
    const southLat = CLAT - 220 / M_PER_DEG_LAT;
    const rt = route([CLNG - 0.0001, southLat], [CLNG + 0.0001, southLat]);
    const res = scoreRoute(rt, [], [], SUN, 1.0, [forest]);
    expect(res.score).toBe(1);
  });

  it('shades a route just past the north edge (canopy shadow overhang)', () => {
    const forest = squareForest(CLAT, CLNG, 200, { height: 15 });
    // Sun at 45° → shadow length == canopy height (15 m). 10 m north of the
    // edge is still inside the cast shadow.
    const northLat = CLAT + 210 / M_PER_DEG_LAT;
    const rt = route([CLNG - 0.0001, northLat], [CLNG + 0.0001, northLat]);
    const res = scoreRoute(rt, [], [], SUN, 1.0, [forest]);
    expect(res.score).toBeLessThan(0.2);
  });

  it('keeps a clearing (multipolygon hole) sunny inside a forest', () => {
    const forest = squareForest(CLAT, CLNG, 500);
    // 200 m-wide clearing centred on the route — larger than the 15 m canopy
    // shadow overhang, so the sampled points stay in the sun.
    forest.holes = [squareForest(CLAT, CLNG, 100).verts];
    const rt = route([CLNG - 0.0001, CLAT], [CLNG + 0.0001, CLAT]);
    const res = scoreRoute(rt, [], [], SUN, 1.0, [forest]);
    expect(res.score).toBe(1);
  });

  it('lets sun through a deciduous forest in winter', () => {
    const forest = squareForest(CLAT, CLNG, 200, { isDeciduous: true });
    const rt = route([CLNG - 0.0001, CLAT], [CLNG + 0.0001, CLAT]);
    const res = scoreRoute(rt, [], [], SUN, 0.05, [forest]);
    expect(res.score).toBeGreaterThan(0.9);
  });
});

describe('scoreRoute — sun moving along the walk (sampler)', () => {
  // Two ~76 m segments walked at the default 1.39 m/s: segment midpoints are
  // reached at ~27 s and ~82 s. A sampler that drops the sun below the horizon
  // after 60 s leaves the first segment sunny and shades the second.
  const rt = {
    geometry: {
      coordinates: [[CLNG, CLAT], [CLNG + 0.001, CLAT], [CLNG + 0.002, CLAT]],
    },
  };

  it('scores each segment with the sun at its own arrival time', () => {
    const sunAt = (elapsedS) =>
      elapsedS < 60 ? { azDeg: 180, altDeg: 45 } : { azDeg: 180, altDeg: -5 };
    const res = scoreRoute(rt, [], [], sunAt);
    expect(res.segShade.map(s => s.shade)).toEqual([false, true]);
    expect(res.score).toBeCloseTo(0.5, 1);
  });

  it('uses the route pace when distance and duration are provided', () => {
    // Same route walked twice as fast: both segment midpoints fall before the
    // 60 s sunset, so the whole route stays sunny.
    const fast = { ...rt, distance: 153, duration: 61 }; // ~2.5 m/s
    const sunAt = (elapsedS) =>
      elapsedS < 60 ? { azDeg: 180, altDeg: 45 } : { azDeg: 180, altDeg: -5 };
    const res = scoreRoute(fast, [], [], sunAt);
    expect(res.score).toBe(1);
  });
});

describe('scoreRoute — building takes priority over tree', () => {
  it('keeps full shade under a building even when a bare winter tree overlaps', () => {
    const building = squareBuilding(CLAT, CLNG, 40, 10);
    const tree = { lat: CLAT, lng: CLNG, height: 10, crownRadius: 4, isDeciduous: true };
    const rt = route([CLNG - 0.0001, CLAT], [CLNG + 0.0001, CLAT]);
    // leafFrac 0.05 → if the tree were consulted it would only add 0.05 shade,
    // but the building must win and keep the score at 0.
    const res = scoreRoute(rt, [building], [tree], SUN, 0.05);
    expect(res.score).toBe(0);
  });
});

describe('rankRoutes', () => {
  const route = (sunScore, distance) => ({ sunScore, distance });

  it('sorts in place, sunniest first, and returns both ends with their gap', () => {
    const routes = [route(0.4, 1000), route(0.9, 1200), route(0.6, 900)];
    const { sunny, shady, delta } = rankRoutes(routes, false);
    expect(sunny.sunScore).toBe(0.9);
    expect(shady.sunScore).toBe(0.4);
    expect(delta).toBe(50);
    expect(routes.map(r => r.sunScore)).toEqual([0.9, 0.6, 0.4]);
  });

  it('uses the single route for both ends', () => {
    const only = route(0.7, 800);
    expect(rankRoutes([only], false)).toEqual({ sunny: only, shady: only, delta: 0 });
  });

  it('picks the shortest route at night, whatever its score', () => {
    const shortest = route(0.5, 700);
    expect(rankRoutes([route(0.9, 1200), shortest, route(0.2, 900)], true).sunny).toBe(shortest);
  });
});

describe('routesAlike', () => {
  it('is true when both are 90 %+ on the same side and under 3 points apart', () => {
    expect(routesAlike(0.99, 0.99)).toBe(true);
    expect(routesAlike(0.90, 0.89)).toBe(false); // 89 is below the 90 % floor
    expect(routesAlike(0.92, 0.90)).toBe(true);
    expect(routesAlike(0.05, 0.03)).toBe(true);
  });
  it('is false at 3 points or more, or away from the extremes', () => {
    expect(routesAlike(0.91, 0.88)).toBe(false);
    expect(routesAlike(0.99, 0.95)).toBe(false);
    expect(routesAlike(0.5, 0.5)).toBe(false);
    expect(routesAlike(0.95, 0.05)).toBe(false);
  });
});

describe('routeScorer', () => {
  const leg = (a, b, distance, duration = 600) => ({ ...route(a, b), distance, duration });
  const pair = (a, b) => ({
    geometry: { coordinates: [...a.geometry.coordinates, ...b.geometry.coordinates.slice(1)] },
    distance: a.distance + b.distance,
    duration: a.duration + b.duration,
    legs: [a, b],
  });
  const west = leg([CLNG - 0.004, CLAT], [CLNG - 0.002, CLAT], 150);
  const east = leg([CLNG - 0.002, CLAT], [CLNG + 0.002, CLAT], 300);

  it('scores a plain route as scoreRoute does', () => {
    const b = [squareBuilding(CLAT, CLNG, 50, 20)];
    expect(routeScorer([east], b, [], SUN)(east)).toEqual(scoreRoute(east, b, [], SUN));
  });

  it('weighs each leg by its length and numbers the segments along the pair', () => {
    const rt = pair(west, east);
    const b = [squareBuilding(CLAT, CLNG, 200, 20)];
    const { score, segShade } = routeScorer([rt], b, [], SUN)(rt);
    const [w, e] = rt.legs.map(l => scoreRoute(l, b, [], SUN));
    expect(e.score).toBeLessThan(w.score);
    expect(score).toBeCloseTo((w.score * 150 + e.score * 300) / 450, 10);
    expect(segShade).toEqual([{ i: 0, shade: w.segShade[0].shade }, { i: 1, shade: e.segShade[0].shade }]);
  });

  it('meets the later sun on the second leg, and scores a shared leg once', () => {
    const slow = leg([CLNG - 0.004, CLAT], [CLNG - 0.002, CLAT], 150, 1000);
    const routes = [pair(west, east), pair(slow, east)];
    const asked = [];
    const score = routeScorer(routes, [], [], (s) => { asked.push(s); return SUN; });
    routes.forEach(score);
    // Three legs, one segment each. The last starts at 800 s, between the two.
    expect(asked).toHaveLength(3);
    [300, 800 + 300, 500].forEach((s, i) => expect(asked[i]).toBeCloseTo(s, -2));
  });
});
