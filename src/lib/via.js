import { haversine } from './helpers.js';
import { tr } from './i18n.js';
import { MAX_RETRACED, retracedShare } from './loops.js';
import { MAX_WALK_M, dedupeRoutes, orsAlts, tooFarError } from './routing.js';

// Two walks end to end as one. ORS snaps the point to the same spot for both,
// so the second leg opens on the vertex the first one closes on. The legs stay
// attached: many routes share them, and routeScorer scores each only once.
function joinLegs(a, b) {
  return {
    geometry: { ...a.geometry, coordinates: [...a.geometry.coordinates, ...b.geometry.coordinates.slice(1)] },
    distance: a.distance + b.distance,
    duration: a.duration + b.duration,
    elevation: { up: a.elevation.up + b.elevation.up, down: a.elevation.down + b.elevation.down },
    legs: [a, b],
  };
}

// Routes from start to end through a point. ORS refuses alternatives as soon
// as there is a point on the way (error 2011): each leg is asked for its own,
// and every way to the point is paired with every way on from it.
export async function buildRoutesVia(start, via, end, onStatus) {
  onStatus(tr('status_routing'));
  const direct = haversine(start.lat, start.lng, via.lat, via.lng) + haversine(via.lat, via.lng, end.lat, end.lng);
  if (direct > MAX_WALK_M) throw tooFarError();
  const legs = await Promise.all([orsAlts(start, via), orsAlts(via, end)]);
  // Not deduped once paired: with a point close to one end, the pairs that
  // differ only there would pass for the same route.
  const [before, after] = legs.map(leg => (leg.length ? dedupeRoutes(leg) : []));
  const routes = before.flatMap(a => after.map(b => joinLegs(a, b)));
  if (start.lat !== end.lat || start.lng !== end.lng) return routes;
  // Back to the start: rather not by the streets of the way out. A point with
  // a single way in leaves no choice.
  const round = routes.filter(rt => retracedShare(rt.geometry.coordinates) <= MAX_RETRACED);
  return round.length ? round : routes;
}
