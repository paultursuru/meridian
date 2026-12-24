import { haversine } from './helpers.js';
import { climbSeconds } from './routing.js';

// Two people leave at the same time, one from each end of a route, and meet
// near the middle: where, for the most sun or the most shade?

// One possible spot every so often along the route.
const STEP_M = 20;
// How much longer one may walk than the other: a share of the whole route,
// but never under two minutes, which nobody notices.
const MAX_GAP = 0.2;
const MIN_GAP_S = 120;

// The spot is judged over the start of the time spent there, not on a single
// shadow passing as they arrive.
export const STAY_S = 30 * 60;
const STAY_SAMPLES = [0, 1 / 3, 2 / 3, 1];
// Spots this close to the best one count as good as it: the fairest wins.
const PLATEAU = 0.05;

const gapOf = s => Math.abs(s.fromStart - s.fromEnd);
export const fairestSpot = list => list.reduce((a, b) => (gapOf(b) < gapOf(a) ? b : a));

// Every spot of a route where neither walks much longer than the other, with
// the seconds each takes to get there. The way up counts for whoever climbs it.
export function meetingSpots(rt) {
  const coords = rt.geometry.coordinates;
  const legs = [];
  let length = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lng1, lat1, ele1 = 0] = coords[i - 1];
    const [lng2, lat2, ele2 = 0] = coords[i];
    const len = haversine(lat1, lng1, lat2, lng2);
    // Same threshold as routing.js: below a metre it is noise.
    const rise = Math.abs(ele2 - ele1) > 1 ? ele2 - ele1 : 0;
    legs.push({ lat1, lng1, lat2, lng2, len, rise });
    length += len;
  }
  if (!length) return [];
  const flat = rt.duration - climbSeconds(rt.elevation);
  const climb = rise => climbSeconds({ up: Math.max(0, rise) });
  const spots = [];
  let walked = 0, before = 0;
  let after = legs.reduce((sum, leg) => sum + climb(-leg.rise), 0);
  for (const { lat1, lng1, lat2, lng2, len, rise } of legs) {
    const steps = Math.max(1, Math.round(len / STEP_M));
    for (let k = 0; k < steps; k++) {
      const f = k / steps;
      const share = (walked + len * f) / length;
      spots.push({
        lat: lat1 + (lat2 - lat1) * f,
        lng: lng1 + (lng2 - lng1) * f,
        fromStart: flat * share + before + climb(rise) * f,
        fromEnd: flat * (1 - share) + after - climb(-rise) * f,
      });
    }
    walked += len;
    before += climb(rise);
    after -= climb(-rise);
  }
  const fair = spots.filter(s => gapOf(s) <= Math.max(rt.duration * MAX_GAP, MIN_GAP_S));
  return fair.length ? fair : [fairestSpot(spots)];
}

// The sunniest and the shadiest spot over every route, each with its route.
// shadeAt(lat, lng, elapsedS): how shaded a point is that long after they left.
export function pickMeetings(routes, spotsOf, shadeAt) {
  const rated = routes.flatMap(rt => spotsOf(rt).map((spot) => {
    // Whoever comes first waits.
    const met = Math.max(spot.fromStart, spot.fromEnd);
    const shade = STAY_SAMPLES.reduce((sum, f) => sum + shadeAt(spot.lat, spot.lng, met + STAY_S * f), 0);
    return { ...spot, rt, sun: 1 - shade / STAY_SAMPLES.length };
  }));
  const top = Math.max(...rated.map(s => s.sun));
  const low = Math.min(...rated.map(s => s.sun));
  return {
    sunny: fairestSpot(rated.filter(s => s.sun >= top - PLATEAU)),
    shady: fairestSpot(rated.filter(s => s.sun <= low + PLATEAU)),
  };
}
