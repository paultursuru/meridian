// Shareable-URL helpers: serialize a search (start/end/stop coords + labels + the
// wall-clock datetime at destination) into query params, and parse them back.
// Params: from=lat,lng · to=lat,lng · via=lat,lng: a stop on the way ·
// fromq/toq/viaq=display labels · dt=YYYY-MM-DDTHH:MM
// · r=sunny|shady: the route on screen · loop=minutes: a walk back to `from` · meet=1: two people meeting
// halfway between `from` and `to` · onboarding=1 when the search is the
// demo the "what do I do?" button opens

const fmt = (n) => n.toFixed(5); // ~1 m precision

function parseCoord(s) {
  if (!s) return null;
  const parts = s.split(',');
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]), lng = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

const coordLabel = ({ lat, lng }) => `${fmt(lat)}, ${fmt(lng)}`;

const ROUTES = new Set(['sunny', 'shady']);

// Wider than the menu, so links outlive a change of its durations.
function parseLoop(s) {
  const minutes = Number(s);
  return Number.isInteger(minutes) && minutes >= 5 && minutes <= 60 ? minutes : null;
}

export function buildShareQuery({ start, end, via = /** @type {{ lat: number, lng: number, label?: string } | null} */ (null), date, time, route = /** @type {string | null} */ (null), loop = /** @type {number | null} */ (null), meet = false, onboarding = false }) {
  const p = new URLSearchParams();
  p.set('from', `${fmt(start.lat)},${fmt(start.lng)}`);
  if (start.label) p.set('fromq', start.label);
  p.set('to', `${fmt(end.lat)},${fmt(end.lng)}`);
  if (end.label) p.set('toq', end.label);
  if (via) {
    p.set('via', `${fmt(via.lat)},${fmt(via.lng)}`);
    if (via.label) p.set('viaq', via.label);
  }
  if (date) p.set('dt', time ? `${date}T${time}` : date);
  if (ROUTES.has(route)) p.set('r', route);
  if (loop) p.set('loop', String(loop));
  if (meet) p.set('meet', '1');
  if (onboarding) p.set('onboarding', '1');
  return p.toString();
}

// The same query with another route on screen, everything else untouched.
export function withRoute(search, route) {
  const p = new URLSearchParams(search);
  if (ROUTES.has(route)) p.set('r', route);
  return p.toString();
}

// Returns { start, end, via, date, time, route, loop, meet, onboarding } — start/end/via are
// {lat, lng, label} or null when absent/invalid; a missing label falls back to
// "lat, lng" so the input still shows something meaningful. route is null
// unless r names one.
export function parseShareQuery(search) {
  const p = new URLSearchParams(search);
  const from = parseCoord(p.get('from'));
  const to   = parseCoord(p.get('to'));
  const start = from ? { ...from, label: p.get('fromq') || coordLabel(from) } : null;
  const end   = to   ? { ...to,   label: p.get('toq')   || coordLabel(to) }   : null;
  const stop = parseCoord(p.get('via'));
  const via = stop ? { ...stop, label: p.get('viaq') || coordLabel(stop) } : null;
  const m = (p.get('dt') || '').match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/);
  const r = p.get('r');
  const route = /** @type {'sunny' | 'shady' | null} */ (r && ROUTES.has(r) ? r : null);
  return { start, end, via, date: m ? m[1] : null, time: m?.[2] ?? null, route, loop: parseLoop(p.get('loop')), meet: p.get('meet') === '1', onboarding: p.get('onboarding') === '1' };
}
