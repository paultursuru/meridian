import { haversine } from './helpers.js';
import { tr } from './i18n.js';
import { orsPost, routeOverlap } from './routing.js';

// ORS returns one loop per call, a different one per seed. Its loops miss the
// length asked for, mostly over, by an amount that depends on the streets
// around: asking for five lengths beats correcting by a fixed factor.
// ORS allows about 40 calls a minute for the whole site: keep this list short.
const LENGTH_FACTORS = [1, 0.9, 0.8, 0.65, 0.5];
// ORS's own flat pace, 5 km/h.
const METRES_PER_MINUTE = 5000 / 60;

// How far from the requested duration a loop may land: a share of it, but
// never under two minutes, which nobody notices.
const DURATION_TOLERANCE = 0.25;
const MIN_TOLERANCE_MIN = 2;
// Above this share of streets walked twice, it is more a there-and-back.
export const MAX_RETRACED = 0.25;

const SAME_LOOP_OVERLAP = 0.9;

const SAMPLE_M = 10;
// Two pavements of one street.
const SAME_STREET_M = 15;
// Closer than this along the walk, two points are simply neighbours.
const NEIGHBOUR_M = 100;

// Share of the loop spent in a street it also takes at another moment.
export function retracedShare(coords) {
  const points = [];
  let walked = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lng1, lat1] = coords[i - 1];
    const [lng2, lat2] = coords[i];
    const len = haversine(lat1, lng1, lat2, lng2);
    const steps = Math.max(1, Math.round(len / SAMPLE_M));
    for (let k = 0; k < steps; k++) {
      const f = k / steps;
      points.push({ at: walked + len * f, lat: lat1 + (lat2 - lat1) * f, lng: lng1 + (lng2 - lng1) * f, len: len / steps });
    }
    walked += len;
  }
  if (!walked) return 0;
  const meets = (a, b) => {
    const along = Math.abs(a.at - b.at);
    // The two ends of a loop are neighbours too.
    return Math.min(along, walked - along) > NEIGHBOUR_M
      && haversine(a.lat, a.lng, b.lat, b.lng) < SAME_STREET_M;
  };
  const retraced = points.reduce((sum, a) => (points.some(b => meets(a, b)) ? sum + a.len : sum), 0);
  return retraced / walked;
}

// The loops worth comparing for sun, closest to the requested duration first.
// When none qualifies, the least bad one: an odd loop beats no loop.
export function pickLoops(loops, minutes) {
  const tolerance = Math.max(minutes * DURATION_TOLERANCE, MIN_TOLERANCE_MIN);
  const rated = loops.map(rt => {
    const off = Math.abs(rt.duration / 60 - minutes);
    const retraced = retracedShare(rt.geometry.coordinates);
    return { rt, off, good: off <= tolerance && retraced <= MAX_RETRACED, badness: off / minutes + retraced };
  });
  const good = rated.filter(l => l.good).sort((a, b) => a.off - b.off);
  if (!good.length) return rated.sort((a, b) => a.badness - b.badness).slice(0, 1).map(l => l.rt);
  // Not dedupeRoutes: its length cap is relative to the shortest route.
  const unique = [];
  for (const { rt } of good) {
    const known = unique.some(u => routeOverlap(rt.geometry.coordinates, u.geometry.coordinates) >= SAME_LOOP_OVERLAP);
    if (!known) unique.push(rt);
  }
  return unique;
}

export async function buildLoops(start, minutes, onStatus) {
  onStatus(tr('status_routing'));
  const answers = await Promise.allSettled(LENGTH_FACTORS.map((factor, i) => orsPost({
    coordinates: [[start.lng, start.lat]],
    elevation: true,
    options: { round_trip: { length: Math.round(minutes * METRES_PER_MINUTE * factor), points: 3, seed: i + 1 } },
  })));
  const loops = answers.flatMap(a => (a.status === 'fulfilled' ? a.value : []));
  // One failed call only means fewer loops to choose from.
  const failed = answers.find(a => a.status === 'rejected');
  if (!loops.length && failed) throw failed.reason;
  return pickLoops(loops, minutes);
}
