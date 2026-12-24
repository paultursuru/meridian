import { haversine } from './helpers.js';

// Ray-casting point-in-polygon (Jordan curve theorem).
// verts: [{lat, lng}, ...] polygon vertices.
function pointInPolygon(lat, lng, verts) {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const xi = verts[i].lng, yi = verts[i].lat;
    const xj = verts[j].lng, yj = verts[j].lat;
    if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

// Returns true if 2D segments AB and CD intersect.
function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1x = bx - ax, d1y = by - ay;
  const d2x = dx - cx, d2y = dy - cy;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-12) return false;
  const t = ((cx - ax) * d2y - (cy - ay) * d2x) / denom;
  const u = ((cx - ax) * d1y - (cy - ay) * d1x) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

// True if the sun-ray segment from (lat1,lng1) to (lat2,lng2) crosses the building polygon.
// This correctly handles buildings that lie anywhere between the ground point and the sLen endpoint,
// not just buildings at exactly sLen distance (which the old point-only check missed at low sun angles).
function sunRayHitsBuilding(lat1, lng1, lat2, lng2, verts) {
  if (pointInPolygon(lat2, lng2, verts)) return true;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    if (segmentsIntersect(lat1, lng1, lat2, lng2, verts[i].lat, verts[i].lng, verts[j].lat, verts[j].lng)) return true;
  }
  return false;
}

// Returns 1.0 if the point is inside a building's shadow, 0 otherwise.
function buildingShadeAt(lat, lng, buildings, shadowDirRad, altRad) {
  const cosLat = Math.cos(lat * Math.PI / 180);
  for (const b of buildings) {
    if (!b.verts || b.verts.length < 3) continue;
    const sLen = b.height / Math.tan(altRad);
    const dLatC = (lat - b.centroid.lat) * 111000;
    const dLngC = (lng - b.centroid.lng) * 111000 * cosLat;
    if (dLatC * dLatC + dLngC * dLngC > (sLen + b.radius) * (sLen + b.radius)) continue;
    const dLat = Math.cos(shadowDirRad) * sLen / 111000;
    const dLng = Math.sin(shadowDirRad) * sLen / (111000 * cosLat);
    if (sunRayHitsBuilding(lat, lng, lat - dLat, lng - dLng, b.verts)) return 1.0;
  }
  return 0;
}

// Returns a shade coefficient [0, 1] from tree shadows.
// deciduousLeafFrac: seasonal leaf fraction for deciduous trees (0.05 winter → 1.0 summer).
function treeShadeAt(lat, lng, trees, shadowDirRad, altRad, deciduousLeafFrac) {
  if (!trees.length) return 0;
  const cosLat = Math.cos(lat * Math.PI / 180);
  for (const tree of trees) {
    const coeff = tree.isDeciduous ? deciduousLeafFrac : 1.0;
    if (coeff <= 0) continue;
    const sLen = tree.height / Math.tan(altRad);
    // Pre-filter: point can only be in shadow if within sLen + crownRadius of the tree base
    const dLatC = (lat - tree.lat) * 111000;
    const dLngC = (lng - tree.lng) * 111000 * cosLat;
    if (dLatC * dLatC + dLngC * dLngC > (sLen + tree.crownRadius) * (sLen + tree.crownRadius)) continue;
    // Reverse-project point toward the sun; if it lands within the crown, point is in shadow
    const dLat = Math.cos(shadowDirRad) * sLen / 111000;
    const dLng = Math.sin(shadowDirRad) * sLen / (111000 * cosLat);
    const dpLat = (lat - dLat - tree.lat) * 111000;
    const dpLng = (lng - dLng - tree.lng) * 111000 * cosLat;
    if (dpLat * dpLat + dpLng * dpLng < tree.crownRadius * tree.crownRadius) return coeff;
  }
  return 0;
}

// A dense canopy still lets some light through the leaves.
const FOREST_CANOPY_DENSITY = 0.85;

// Returns a shade coefficient [0, 1] from forest/wood canopy polygons.
// Same reverse-projection as trees: the point is shaded if, moved toward the
// sun by the canopy shadow length, it lands under the canopy. This keeps the
// sun-side edge of a forest sunny and the inside/shadow-side edge shaded.
function forestShadeAt(lat, lng, forests, shadowDirRad, altRad, deciduousLeafFrac) {
  if (!forests.length) return 0;
  const cosLat = Math.cos(lat * Math.PI / 180);
  for (const f of forests) {
    const coeff = FOREST_CANOPY_DENSITY * (f.isDeciduous ? deciduousLeafFrac : 1.0);
    if (coeff <= 0) continue;
    const sLen = f.height / Math.tan(altRad);
    const pLat = lat - Math.cos(shadowDirRad) * sLen / 111000;
    const pLng = lng - Math.sin(shadowDirRad) * sLen / (111000 * cosLat);
    // Forest polygons can be huge, so pre-filter on their bounding box instead
    // of a centroid radius.
    if (pLat < f.bbox.s || pLat > f.bbox.n || pLng < f.bbox.w || pLng > f.bbox.e) continue;
    if (pointInPolygon(pLat, pLng, f.verts)) {
      // Inner rings of multipolygon forests are clearings — no canopy there.
      if (f.holes?.some(h => pointInPolygon(pLat, pLng, h))) continue;
      return coeff;
    }
  }
  return 0;
}

// How shaded a spot is under a given sun, 0 to 1. Buildings take priority
// (full shade); vegetation adds fractional shade if no building covers it.
export function shadeAt(lat, lng, { azDeg, altDeg }, buildings, trees, deciduousLeafFrac, forests) {
  if (altDeg <= 0) return 1;
  const altRad       = altDeg * Math.PI / 180;
  const shadowDirRad = ((azDeg + 180) % 360) * Math.PI / 180;
  return buildingShadeAt(lat, lng, buildings, shadowDirRad, altRad) || Math.max(
    treeShadeAt(lat, lng, trees, shadowDirRad, altRad, deciduousLeafFrac),
    forestShadeAt(lat, lng, forests, shadowDirRad, altRad, deciduousLeafFrac),
  );
}

// Fractions along each segment where shade is sampled (25%, 50%, 75%).
const TEST_FRACTIONS = [0.25, 0.5, 0.75];

// Fallback walking speed when the route carries no distance/duration. Same
// flat pace ORS returns, so a route missing its duration is scored as the same
// walker rather than a slower invented one.
const DEFAULT_WALK_MS = 5 / 3.6; // 5 km/h in m/s

// Returns { score: [0,1], segShade: [{i, shade}] }
// score = fraction of distance in sun (1 = fully sunny, 0 = fully shaded).
// Every segment is tested at 3 points; score is fractional, shade boolean uses majority vote.
// trees, deciduousLeafFrac and forests are optional (defaults to no vegetation).
// sun is either a static { azDeg, altDeg } or a sampler (elapsedS) => { azDeg, altDeg }
// (see makeSunSampler in sun.js) — with a sampler, each segment is scored with
// the sun where it will actually be at that point of the walk.
export function scoreRoute(rt, buildings, trees = [], sun, deciduousLeafFrac = 1.0, forests = []) {
  const coords = rt.geometry.coordinates;
  const segShade = [];

  const sunAt = typeof sun === 'function' ? sun : () => sun;
  // Average pace over the whole route, ascent included (routing.js folds the
  // climb supplement into duration), so a hilly route is sampled against a
  // later sun instead of one it would only meet walking on the flat.
  const speed = rt.duration > 0 ? rt.distance / rt.duration : DEFAULT_WALK_MS;

  let sunLen = 0, totalLen = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const [lng1, lat1] = coords[i];
    const [lng2, lat2] = coords[i + 1];
    const segLen = haversine(lat1, lng1, lat2, lng2);

    const sunHere = sunAt((totalLen + segLen / 2) / speed);
    totalLen += segLen;

    if (sunHere.altDeg <= 0) {
      segShade.push({ i, shade: true });
      continue;
    }

    let shadeSum = 0;
    for (const f of TEST_FRACTIONS) {
      const lat = lat1 + (lat2 - lat1) * f;
      const lng = lng1 + (lng2 - lng1) * f;
      shadeSum += shadeAt(lat, lng, sunHere, buildings, trees, deciduousLeafFrac, forests);
    }

    const shadeRatio = shadeSum / TEST_FRACTIONS.length;
    sunLen += segLen * (1 - shadeRatio);
    segShade.push({ i, shade: shadeRatio >= 0.5 });
  }

  return { score: totalLen > 0 ? sunLen / totalLen : 0.5, segShade };
}

// scoreRoute for several routes at one departure time. Routes through a point
// (via.js) pair a few legs in many ways: each leg is scored once, where scoring
// the pairs whole made every scrubber tick several times longer. A second leg
// starts at the average time the point is reached, a few minutes off at most.
export function routeScorer(routes, buildings, trees, sun, deciduousLeafFrac, forests) {
  const sunAt = typeof sun === 'function' ? sun : () => sun;
  const firstLegs = [...new Set(routes.flatMap(rt => (rt.legs ? [rt.legs[0]] : [])))];
  const reached = firstLegs.reduce((sum, leg) => sum + leg.duration, 0) / firstLegs.length;
  const known = new Map();
  const scoreLeg = (leg, delay) => {
    if (!known.has(leg)) {
      known.set(leg, scoreRoute(leg, buildings, trees, s => sunAt(s + delay), deciduousLeafFrac, forests));
    }
    return known.get(leg);
  };
  return (rt) => {
    if (!rt.legs) return scoreRoute(rt, buildings, trees, sun, deciduousLeafFrac, forests);
    const [a, b] = rt.legs;
    const before = scoreLeg(a, 0), after = scoreLeg(b, reached);
    const offset = a.geometry.coordinates.length - 1;
    return {
      score: rt.distance > 0 ? (before.score * a.distance + after.score * b.distance) / rt.distance : 0.5,
      segShade: [...before.segShade, ...after.segShade.map(({ i, shade }) => ({ i: i + offset, shade }))],
    };
  };
}

// True when both routes sit 90 % or more on the same side (both sunny or both
// shady) and are less than 3 points apart: the tabs stay, a note says so.
// Scores are 0..1 and compared at the percentage the panel displays.
export function routesAlike(scoreA, scoreB) {
  const a = Math.round(scoreA * 100);
  const b = Math.round(scoreB * 100);
  const sameSide = (a >= 90 && b >= 90) || (a <= 10 && b <= 10);
  return sameSide && Math.abs(a - b) < 3;
}

// Sorts scored routes in place, sunniest first, and picks the two to show.
// Night collapses the sunny/shady distinction: only the shortest route.
export function rankRoutes(routes, night) {
  routes.sort((a, b) => b.sunScore - a.sunScore);
  const shady = routes[routes.length - 1];
  const sunny = night ? routes.reduce((a, b) => (b.distance < a.distance ? b : a)) : routes[0];
  return { sunny, shady, delta: Math.round((sunny.sunScore - shady.sunScore) * 100) };
}
