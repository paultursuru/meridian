// When to leave: scores the routes over the rest of the day and picks the
// departure worth pointing out, if any. No DOM and no clock in here.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const QUARTER = 15 * MINUTE;

// A gain smaller than either is not worth moving a walk for.
export const MIN_POINTS = 10;
export const MIN_MINUTES = 2;
// Departures this close to the best one count as good as it.
const PLATEAU_POINTS = 3;

// Every round quarter of an hour from one instant to another.
export function quarterHours(from, to) {
  const instants = [];
  for (let t = Math.ceil(from / QUARTER) * QUARTER; t <= to; t += QUARTER) instants.push(t);
  return instants;
}

// The searched instant, an hour later, and every round quarter until sunset.
export function departureInstants(from, sunset) {
  const instants = new Set([from, ...quarterHours(from, sunset)]);
  if (from + HOUR <= sunset) instants.add(from + HOUR);
  return [...instants].sort((a, b) => a - b);
}

// scoreAt(route, instant) returns the share of the route in the sun, 0 to 1.
// pause() runs before each route, not each instant: one instant in a dense
// centre is several frames' worth of work on a phone. Null once stale.
export async function scoreDepartures(routes, instants, { scoreAt, pause, stale }) {
  // A copy: ranking sorts the original in place while this waits.
  const mine = [...routes];
  const rows = [];
  for (const t of instants) {
    const routesAt = [];
    for (const rt of mine) {
      await pause();
      if (stale()) return null;
      const share = scoreAt(rt, t);
      routesAt.push({ points: share * 100, minutes: share * rt.duration / 60 });
    }
    rows.push({ t, routes: routesAt });
  }
  return rows;
}

// goal: 'sunny' or 'shady', which also names the route its tab shows.
// usable(t): the sun is high enough and the sky clear enough to say anything.
// isNow: the search is for right now, not a later departure.
// Returns { kind: 'soon' | 'later' | 'now', minutes, from, to } or null.
export function pickDeparture(rows, goal, { usable, isNow }) {
  if (!rows.length || !usable(rows[0].t)) return null;
  const sign = goal === 'sunny' ? 1 : -1;
  // Higher is better for either goal from here on.
  const offers = rows.filter(row => usable(row.t)).map(({ t, routes }) => {
    const best = routes.reduce((a, b) => ((b.points - a.points) * sign > 0 ? b : a));
    return { t, points: best.points * sign, minutes: best.minutes * sign };
  });
  const [start, ...rest] = offers;
  const worthIt = (a, b) => a.points - b.points >= MIN_POINTS && Math.round(a.minutes - b.minutes) >= MIN_MINUTES;
  const best = (list) => list.reduce((a, b) => (b.points > a.points ? b : a));
  const advice = (kind, minutes, from, to = from) => ({ kind, minutes: Math.round(minutes), from, to });

  const soon = rest.filter(o => o.t <= start.t + HOUR);
  if (soon.length) {
    const top = best(soon);
    const first = soon.find(o => top.points - o.points <= PLATEAU_POINTS && worthIt(o, start));
    if (first) return advice('soon', first.minutes - start.minutes, first.t);
  }
  // Shade only gets deeper towards sunset: its best time of day says nothing.
  if (goal !== 'sunny') return null;

  if (rest.length) {
    const top = best(rest);
    const good = (o) => top.points - o.points <= PLATEAU_POINTS && worthIt(o, start);
    if (good(top)) {
      let lo = rest.indexOf(top), hi = lo;
      while (lo > 0 && good(rest[lo - 1])) lo--;
      while (hi < rest.length - 1 && good(rest[hi + 1])) hi++;
      return advice('later', rest[lo].minutes - start.minutes, rest[lo].t, rest[hi].t);
    }
  }

  const inAnHour = rest.find(o => o.t === start.t + HOUR);
  if (isNow && inAnHour && worthIt(start, inAnHour)) {
    return advice('now', start.minutes - inAnHour.minutes, start.t);
  }
  return null;
}
