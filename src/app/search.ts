import * as Sentry from '@sentry/astro';
import { getSun, isNight, nextSunriseAfter } from '../lib/sun.js';
import { geocode } from '../lib/geocode.js';
import { buildRoutes } from '../lib/routing.js';
import { buildLoops } from '../lib/loops.js';
import { buildRoutesVia } from '../lib/via.js';
import { meetingSpots } from '../lib/meeting.js';
import { routesBbox, fetchBuildings } from '../lib/buildings.js';
import { fetchTileBuildings } from '../lib/tileBuildings.js';
import { fetchVegetation } from '../lib/trees.js';
import { searchErrorToast } from '../lib/errors.js';
import { resolveTimeZone, zonedTimeToUtc, formatTimeInZone, dateValueInZone } from '../lib/timezone.js';
import { fetchWeather } from '../lib/weather.js';
import { setStatus, showToast, hideScrubber } from '../lib/ui.js';
import { tr } from '../lib/i18n.js';
import { track } from '../lib/analytics.js';
import { map, mapLoaded, mapReady } from './mapApi';
import { el, input, button } from './dom';
import { state, urlHasSearch } from './state';
import { field, searchAnchor, setMode, mirrorStart } from './fields';
import { closeDepartPopover } from './departure';
import { hideAppDescription, showOnboardingNote } from './intro';
import { createSearchSession, type ShadeData } from './searchSession';

// Coded like the ones routing.js and geocode.js raise: translated message
// for the toast, code for the `search` event.
type CodedError = Error & { code?: string; role?: string; status?: number };
function noRouteError(): CodedError {
  const err: CodedError = new Error(tr('error_no_route'));
  err.code = 'NO_ROUTE';
  return err;
}

// What to say when a place is missing.
const NEEDS = { route: 'alert_empty', loop: 'loop_needs_start', meet: 'meet_needs_two' } as const;

export function setSearchBusy(busy: boolean) {
  button('search-btn').disabled = busy;
  button('depart-toggle').disabled = busy;
  button('depart-confirm').disabled = busy;
  for (const choice of el('loop-options').querySelectorAll('button')) choice.disabled = busy;
}

// One listener; each night search rebuilds its target.
let goToSunrise: () => void = () => {};

export function initSearch() {
  button('night-sunrise-btn').addEventListener('click', () => goToSunrise());
}

function prepareSunriseJump(tDate: Date, lat: number, lng: number, timeZone: string) {
  const nextSunrise = nextSunriseAfter(tDate, lat, lng);
  const sunriseDateV = dateValueInZone(nextSunrise, timeZone);
  const sunriseTimeV = formatTimeInZone(nextSunrise, timeZone);
  button('night-sunrise-btn').textContent = tr('night_sunrise_btn', { time: sunriseTimeV });
  // One per search: a double tap is one intent, not two.
  let sunriseJumped = false;
  goToSunrise = () => {
    if (!sunriseJumped) {
      sunriseJumped = true;
      track('sunrise_jump', { stage: 'clicked' });
    }
    input('inp-date').value = sunriseDateV;
    input('inp-time').value = sunriseTimeV;
    handleSearch();
  };
}

// Outside Switzerland, the basemap tiles answer in ms where Overpass takes ~11s.
// Anything short of a usable answer falls through to Overpass, unless the route
// is so long that its whole bbox would be too heavy.
async function loadBuildings(
  routes: Awaited<ReturnType<typeof buildRoutes>>,
  bbox: ReturnType<typeof routesBbox>,
  switzerland: boolean,
  searchStatus: (msg: string | null) => void,
): Promise<ShadeData> {
  searchStatus(tr('status_buildings'));
  if (!switzerland) {
    // The footprints come out of MapLibre's tiles, loaded on demand.
    await map.ensureBasemapGl();
    const { bboxZoom, fitToBbox, glZoom, queryBuildingFeatures, viewportBbox, viewAt } = map;
    const tileRes = await fetchTileBuildings(
      routes,
      { bboxZoom, fitToBbox, glZoom, queryBuildingFeatures, viewportBbox, viewAt },
      (i: number, n: number) => searchStatus(tr('status_buildings_segment', { i: String(i), n: String(n) })),
    );
    if (tileRes.status === 'ok') return tileRes;
    if (tileRes.reason === 'too_long') return { buildings: [], status: 'failed', source: 'tiles', cause: 'too_long' };
    // Back to the generic message after the per-segment ones.
    searchStatus(tr('status_buildings'));
  }
  return fetchBuildings(bbox, { switzerland });
}

export async function handleSearch(
  { onboarding: demo = false, route = null, loop: askedLoop = null }:
  { onboarding?: boolean; route?: 'sunny' | 'shady' | null; loop?: number | null } = {},
) {
  const searchStart = performance.now();
  const startQ = input('inp-start').value.trim();
  if (state.mode === 'loop') {
    if (startQ && !askedLoop && !state.loop) {
      // Enter in the start field: how long is still to be said.
      el('loop-options').querySelector('button')!.focus();
      return;
    }
    mirrorStart();
  }
  const endQ   = input('inp-end').value.trim();
  // Empty without a stop: closing its field empties it.
  const viaQ   = input('inp-via').value.trim();
  const dateV  = input('inp-date').value;
  const timeV  = input('inp-time').value;

  // Point at the missing field, not just name it.
  if (!startQ || !endQ) {
    // Otherwise the toast stacks on the intro bubble, which already says
    // to fill the fields.
    hideAppDescription();
    showToast(tr(NEEDS[state.mode]));
    input(startQ ? 'inp-end' : 'inp-start').focus();
    return;
  }

  // Past the check: a refused search must not make the running one stale.
  const mySearchGen = ++state.searchGeneration;
  state.onboarding = demo;
  // The same loop at another time, as long as both ends still match.
  const sameLoop = askedLoop ?? (startQ === endQ ? state.loop : null);
  state.loop = sameLoop;
  // Through a stop, the walk is as long as the stop makes it.
  const meet = state.mode === 'meet';
  const loop = viaQ || meet ? null : sameLoop;
  // The stop that stood in for the loop is gone: back to the stroll's form.
  if (loop) setMode('loop');
  // From the empty app, showFirst pushes an entry and sets this. Over a
  // search, the entry stays that search's: pushed by us, or the link's.
  if (!urlHasSearch()) state.searchEntryPushed = false;
  // Superseded, or undone by Back: checked after each long await.
  const stale = () => mySearchGen !== state.searchGeneration;
  // Also silences the status writes from inside buildRoutes and the tile pass.
  const searchStatus = (msg: string | null) => { if (!stale()) setStatus(msg); };

  setSearchBusy(true);
  closeDepartPopover();
  hideAppDescription();
  // The note gives the demo's date: no popover on top of it.
  showOnboardingNote(demo);
  // A result under this search stops matching the fields. If the search
  // fails, the result puts them back (catch below).
  el('results').classList.remove('on');
  hideScrubber();

  // Where a failure happened, for the `search` event: the code says what.
  let step: 'geocode' | 'time' | 'route' | 'map' | 'shade' | 'render' = 'geocode';
  try {
    searchStatus(tr('status_geocoding'));
    // Same anchor as the autocomplete: typed + Enter resolves where the
    // suggestions would.
    const startP = field('start').getPlace() ?? geocode(startQ, { role: 'start', near: searchAnchor('end') });
    const [startC, endC, viaC] = await Promise.all([
      startP,
      loop || (viaQ && startQ === endQ) ? startP : field('end').getPlace() ?? geocode(endQ, { role: 'end', near: searchAnchor('start') }),
      viaQ ? field('via').getPlace() ?? geocode(viaQ, { role: 'via', near: searchAnchor('start') }) : null,
    ]);
    // Each call from here on is one a stale search must not make, the
    // router's above all: its quota is counted.
    if (stale()) return;
    const midLat = (startC.lat + endC.lat) / 2;
    const midLng = (startC.lng + endC.lng) / 2;
    // Every point Swiss, since a route could cross the border. A missing
    // countryCode counts as not Swiss.
    const switzerland = startC.countryCode === 'ch' && endC.countryCode === 'ch'
      && (!viaC || viaC.countryCode === 'ch');

    // The date/time fields are wall-clock time at the route, not the browser.
    step = 'time';
    const destTz = await resolveTimeZone(midLat, midLng);
    if (stale()) return;
    const tDate = dateV ? zonedTimeToUtc(`${dateV}T${timeV || '12:00'}`, destTz) : new Date();

    const sun = getSun(tDate, midLat, midLng);
    // Night: no weather, no shadows, just the shortest route.
    const night = isNight(tDate, midLat, midLng);
    // Started now, awaited late. The whole day, hourly, so the scrubber can
    // re-sample it. Null beyond the forecast horizon or on error.
    const weatherP = night ? Promise.resolve(null) : fetchWeather(midLat, midLng, tDate);

    step = 'route';
    const found = loop ? await buildLoops(startC, loop, searchStatus)
      : viaC ? await buildRoutesVia(startC, viaC, endC, searchStatus)
      : await buildRoutes(startC, endC, searchStatus);
    // At night only one is shown: for a loop, the closest to the duration
    // asked for, which comes first, and not the shortest.
    const routes = loop && night ? found.slice(0, 1) : found;
    if (stale()) return;
    // Once per search: the sun moves, not where they can meet.
    const spots = meet
      ? new Map<(typeof routes)[number], ReturnType<typeof meetingSpots>>(routes.map((rt: (typeof routes)[number]) => [rt, meetingSpots(rt)]))
      : null;
    // No spot at all between two people at the same place.
    if (!routes.length || (spots && ![...spots.values()].some(s => s.length))) throw noRouteError();

    // The form answers before map.js has loaded, and so do the geocoder and
    // the routing. The buildings and the drawing need the map.
    step = 'map';
    if (!mapLoaded()) searchStatus(tr('map_loading'));
    await mapReady;
    if (stale()) return;

    step = 'shade';
    const bbox = routesBbox(routes);
    let shade: ShadeData | null = null;
    let vegP: ReturnType<typeof fetchVegetation> | null = null;
    if (!night) {
      shade = await loadBuildings(routes, bbox, switzerland, searchStatus);
      // Before the vegetation fetch: no Overpass call for a search nobody
      // will see.
      if (stale()) return;
      searchStatus(tr('status_shadows', { n: String(shade.buildings.length), r: String(routes.length) }));
      // Never blocks the first render: vegetation always hits Overpass, up to
      // ~13s with retries, where buildings land in ~1s.
      vegP = fetchVegetation(bbox);
    }

    step = 'render';
    // Not before: a search that fails or goes stale would leave the routes
    // on screen with its sunrise.
    if (night) prepareSunriseJump(tDate, midLat, midLng, destTz);
    const session = createSearchSession({
      startC, endC, viaC, startQ, endQ, viaQ, demo, searchStart,
      midLat, midLng, destTz, tDate, sun, night, switzerland,
      routes, spots, shade, route, loop, stale,
    });
    session.showFirst();

    const hourlyWeather = await weatherP;
    if (stale()) return;
    session.applyWeather(hourlyWeather);
    session.announceResult();
    session.startScrubber();

    if (vegP) {
      vegP.then(vegRes => {
        // Dropped if a newer search started meanwhile.
        if (stale()) return;
        session.applyVegetation(vegRes);
        session.reportSearch();
        session.scoreDay();
      });
    } else {
      session.reportSearch();
    }
  } catch (err) {
    // Undone or superseded: its failure is nobody's news.
    if (stale()) return;
    setStatus(null);
    state.shown?.restore();
    const { code, role, status: http } = (err ?? {}) as CodedError;
    showToast(searchErrorToast(err));
    console.error(err);
    // Never send err.message: it can embed the address the user typed.
    track('search', {
      status: 'error',
      code: code ?? 'unknown',
      step,
      ...(role ? { field: role } : {}),
      ...(loop ? { loop } : {}),
      ...(viaQ ? { via: true } : {}),
      ...(meet ? { meet: true } : {}),
      // The upstream's HTTP status (ORS 400 vs 404 vs 502), which `code`
      // folds together: seven ROUTE_FAILED in one session on 2026-12-19
      // could not be told apart from the logs, which drop /api/ queries.
      ...(http ? { http } : {}),
      ms: Math.round(performance.now() - searchStart),
    });
    // Neither the user's input nor an upstream's known answer: worth a
    // report. Production only, since the e2e specs raise these on purpose.
    if (import.meta.env.PROD && (!code || code === 'NETWORK')) {
      Sentry.captureException(err, { tags: { step, code: code ?? 'unknown' } });
    }
  } finally {
    // A stale search leaves the buttons to whoever made it stale.
    if (!stale()) setSearchBusy(false);
  }
}
