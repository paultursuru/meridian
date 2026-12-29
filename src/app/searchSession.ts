import { getSun, getSunTimes, makeSunSampler, isGrazingSun, GRAZING_SUN_DEG, isEclipseWindow, ECLIPSE_2026 } from '../lib/sun.js';
import { heightNote, type fetchBuildings } from '../lib/buildings.js';
import type { fetchVegetation } from '../lib/trees.js';
import type { buildRoutes } from '../lib/routing.js';
import { routeScorer, rankRoutes, scoreRoute, shadeAt } from '../lib/shadow.js';
import { STAY_S, fairestSpot, pickMeetings, type meetingSpots } from '../lib/meeting.js';
import { departureInstants, quarterHours, scoreDepartures, pickDeparture } from '../lib/bestDeparture.js';
import { deciduousLeafFrac } from '../lib/season.js';
import { dateValueInZone, formatTimeInZone, minutesInZone } from '../lib/timezone.js';
import { weatherAt, isForecastable, type fetchWeather } from '../lib/weather.js';
import { preselectTab } from '../lib/preselect.js';
import { showResults, showQualityNote, showScrubber, hideScrubber, reshowScrubber, setScrubberLabel, announce } from '../lib/ui.js';
import { buildShareQuery } from '../lib/share.js';
import { notifySearchSucceeded } from '../lib/pwa.js';
import { fmtHm, fmtDur, placeShortName } from '../lib/helpers.js';
import { tr } from '../lib/i18n.js';
import { track } from '../lib/analytics.js';
import { map, selectRoute, reselectActiveRoute, activeRoute } from './mapApi';
import { el, input } from './dom';
import { state, urlHasSearch } from './state';
import { restoreStop, setMode } from './fields';
import { updateSunInfo, updateMapWeather } from './sunInfo';
import { syncHourBadges } from './hourBadges';
import { setDepartAdvice, clearDepartAdvice } from './departAdvice';
import { setSunRibbon, clearSunRibbon } from './sunRibbon';
import { hideOnboardingButton, showOnboardingNote } from './intro';
import { showFormSummary, updateFormSummary } from './formSummary';

// Cloud cover (%) above which the sunny/shady distinction stops mattering
const OVERCAST_PCT = 60;

// A search this recent is still for now: the form fills whole minutes, and the
// routes and trees take a while to land.
const NOW_TOLERANCE_MS = 5 * 60_000;

type BuildingsResult = Awaited<ReturnType<typeof fetchBuildings>>;
type VegetationResult = Awaited<ReturnType<typeof fetchVegetation>>;
type HourlyWeather = Awaited<ReturnType<typeof fetchWeather>>;

// cause: why a 'failed' fetch came back empty (failReason, or 'too_long').
export type ShadeData = Pick<BuildingsResult, 'buildings' | 'status' | 'source'> & { cause?: string };

type Spot = ReturnType<typeof meetingSpots>[number];

export type SearchContext = {
  startC: { lat: number; lng: number; countryCode?: string };
  endC: { lat: number; lng: number; countryCode?: string };
  // The stop on the way, null without one.
  viaC: { lat: number; lng: number; countryCode?: string } | null;
  startQ: string;
  endQ: string;
  viaQ: string;
  demo: boolean;
  searchStart: number;
  midLat: number;
  midLng: number;
  destTz: string;
  tDate: Date;
  sun: { azDeg: number; altDeg: number };
  night: boolean;
  switzerland: boolean;
  routes: Awaited<ReturnType<typeof buildRoutes>>;
  // Two people leaving from the two ends: where each route lets them meet.
  // Null for a walk.
  spots: Map<Awaited<ReturnType<typeof buildRoutes>>[number], Spot[]> | null;
  // Null at night, which fetches no buildings.
  shade: ShadeData | null;
  // The route a shared link opens on. Null lets the weather pick.
  route: 'sunny' | 'shady' | null;
  // Minutes asked for, when the walk comes back to its start.
  loop: number | null;
  // A newer search, or Back, has made this one stale.
  stale: () => boolean;
};

// A search on screen, from its first render to its last refinement.
// Buildings are fixed for the search; weather and vegetation land later, and
// the scrubber moves the instant.
export function createSearchSession(ctx: SearchContext) {
  const { startC, endC, viaC, startQ, endQ, viaQ, demo, searchStart, midLat, midLng, destTz, tDate, sun, night, switzerland, routes, spots, shade, route, loop, stale } = ctx;

  const sunTimes = getSunTimes(tDate, midLat, midLng);
  // Fixed per search (the scrubber stays in the day). Gates the marker.
  const eclipseDay = switzerland && dateValueInZone(tDate, destTz) === ECLIPSE_2026.date;
  // A single route still has a sunny and a shady spot to meet at.
  const single = night || (!spots && routes.length === 1);
  const buildings = shade?.buildings ?? [];
  const buildingsStatus = shade?.status ?? 'ok';
  const buildingsSource = shade?.source ?? (switzerland ? 'swisstopo' : 'osm');
  const buildingsCause = shade?.cause;
  const leafFrac = night ? 1 : deciduousLeafFrac(tDate, midLat);
  const nightNote = tr(spots ? 'meet_night_note' : loop ? 'loop_night_note' : 'night_note');
  let trees: VegetationResult['trees'] = [];
  let forests: VegetationResult['forests'] = [];
  let vegStatus: VegetationResult['status'] = 'ok';
  // The Overpass instance behind vegetation, which stands for buildings too
  // (same bbox). Null at night.
  let vegUpstream: string | null = null;
  let hourlyWeather: HourlyWeather = null;
  // renderAt dims the ratio bar on 'failed'; vegetation refines it.
  let heightState: ReturnType<typeof heightNote>['state'] = 'ok';
  // Sunny minus shady score, set by renderAt.
  let delta = 0;
  // The routes as last ranked by renderAt.
  let ranked: ReturnType<typeof rankRoutes> | ReturnType<typeof rankMeetings> | null = null;
  let currentInstant = tDate;
  let msToFirstRender = 0;
  // The scrubber comes with the weather, and not at night.
  let scrubberShown = false;

  // On the first call vegStatus is still an optimistic 'ok', so only
  // 'partial' can be wrong: applyVegetation re-runs this.
  function updateHeightNote() {
    if (night) { showQualityNote(null); return; }
    const note = heightNote({ buildingsStatus, buildings, vegStatus, source: buildingsSource, cause: buildingsCause });
    heightState = note.state;
    showQualityNote(note);
  }

  // At the rendered instant. Empty until the weather lands. Runs after every
  // other note of the hour is set (renderAt) and whenever the forecast lands,
  // so the badges over the scrubber follow from here.
  function updateWeatherInfo(atDate: Date) {
    const w = weatherAt(hourlyWeather, atDate);
    const overcast = !!w && w.cloudCover >= OVERCAST_PCT;
    if (overcast) el('weather-note-text').textContent = tr('weather_overcast', { pct: String(Math.round(w.cloudCover)) });
    el('weather-note').classList.toggle('on', overcast);
    updateMapWeather(w);
    syncHourBadges(w?.cloudCover ?? null);
  }

  const via = viaC && { ...viaC, label: viaQ };
  const shareUrl = (atDate: Date) => location.pathname + '?' + buildShareQuery({
    start: { ...startC, label: startQ },
    end:   { ...endC,   label: endQ },
    via,
    date: dateValueInZone(atDate, destTz),
    time: formatTimeInZone(atDate, destTz),
    route: activeRoute(),
    loop,
    meet: !!spots,
    // Kept through scrubs, so a reload or a shared demo opens as the demo.
    onboarding: demo,
  });

  const summarize = (atDate: Date) => updateFormSummary({
    start: startQ,
    via: viaQ,
    meet: !!spots,
    end: loop ? tr('loop_summary', { min: String(loop) }) : endQ,
    date: dateValueInZone(atDate, destTz),
    time: formatTimeInZone(atDate, destTz),
    today: dateValueInZone(new Date(), destTz),
  });

  const scorerAt = (atDate: Date) =>
    routeScorer(routes, buildings, trees, makeSunSampler(atDate, midLat, midLng), leafFrac, forests);

  const meetingsAt = (atDate: Date) => {
    const sunAt = makeSunSampler(atDate, midLat, midLng);
    return pickMeetings(routes, (rt: (typeof routes)[number]) => spots!.get(rt)!,
      (lat: number, lng: number, s: number) => shadeAt(lat, lng, sunAt(s), buildings, trees, leafFrac, forests));
  };

  // What rankRoutes gives for a walk. The score is the spot's, over the start
  // of the time spent there. The line keeps the shade of the walks, the second
  // person's going the other way.
  function rankMeetings(atDate: Date) {
    const sunAt = makeSunSampler(atDate, midLat, midLng);
    const view = (rt: (typeof routes)[number], spot: Spot, sunScore: number) => {
      const both = (s: number) => sunAt(Math.min(s, rt.duration - s));
      return { ...rt, sunScore, spot, segShade: scoreRoute(rt, buildings, trees, both, leafFrac, forests).segShade };
    };
    if (night) {
      const rt = routes.reduce((a, b) => (b.distance < a.distance ? b : a));
      const only = view(rt, fairestSpot(spots!.get(rt)!), 0);
      return { sunny: only, shady: only, delta: 0 };
    }
    const { sunny, shady } = meetingsAt(atDate);
    return {
      sunny: view(sunny.rt, sunny, sunny.sun),
      shady: view(shady.rt, shady, shady.sun),
      delta: Math.round((sunny.sun - shady.sun) * 100),
    };
  }

  // By name, not "you" and "them": a shared link is read by the other person.
  const meetTimes = ({ fromStart, fromEnd }: Spot) => {
    const name = (q: string) => { const n = placeShortName(q); return n.length > 20 ? `${n.slice(0, 19)}…` : n; };
    const min = (s: number) => String(Math.round(s / 60));
    // A narrow screen breaks the line between the two, never inside one.
    return tr('meet_times', { a: min(fromStart), from: name(startQ), b: min(fromEnd), to: name(endQ) })
      .split(' · ').map(half => half.replaceAll(' ', '\u00a0')).join(' · ');
  };
  const spotOf = (rt: object) => ('spot' in rt ? rt.spot as Spot : null);

  // Re-scores the fetched routes for one instant and redraws. Only the sun
  // moves, so this is cheap enough for every scrubber tick. Only the first
  // render frames the route: later ones keep the user's zoom and pan.
  function renderAt(atDate: Date, { fit = false } = {}) {
    const sunNow = getSun(atDate, midLat, midLng);
    updateSunInfo(sunNow, { lat: midLat, lng: midLng }, destTz, atDate);
    // Swiss routes only. Wins over the grazing-sun note: both say "trust
    // this less", the eclipse says why.
    const eclipse = switzerland && !night
      && isEclipseWindow(dateValueInZone(atDate, destTz), minutesInZone(atDate, destTz));
    el('eclipse-note').classList.toggle('on', eclipse);
    el('grazing-sun-note').classList.toggle('on', !night && !eclipse && isGrazingSun(sunNow.altDeg));
    updateWeatherInfo(atDate);
    summarize(atDate);

    // The sun moves ~11° over a 45-min walk: each segment is scored at its
    // estimated arrival time.
    if (spots) {
      ranked = rankMeetings(atDate);
    } else {
      const scoreOf = scorerAt(atDate);
      routes.forEach(rt => {
        const { score, segShade } = scoreOf(rt);
        rt.sunScore = score;
        rt.segShade = segShade;
      });
      ranked = rankRoutes(routes, night);
    }
    delta = ranked.delta;

    map.displayRoutes(startC, endC, ranked.sunny, single ? null : ranked.shady, { fit, via: viaC });
    showResults(ranked.sunny, ranked.shady, single, night, heightState === 'failed');
    for (const [id, rt] of [['sunny-delta', ranked.sunny], ['shady-delta', ranked.shady]] as const) {
      const spot = spotOf(rt);
      if (spot) el(id).textContent = meetTimes(spot);
    }

    // The URL always holds the instant on screen, scrubbed or not.
    history.replaceState(null, '', shareUrl(atDate));
  }

  function showFirst() {
    el('night-note-text').textContent = nightNote;
    clearDepartAdvice();
    clearSunRibbon();
    updateHeightNote();
    // A search started from the empty app pushes its own entry so Back
    // undoes it, before renderAt's replaceState can touch the empty app's.
    // Later searches and scrubs replace it; a shared link pushes nothing.
    if (!urlHasSearch()) {
      history.pushState(null, '', shareUrl(tDate));
      state.searchEntryPushed = true;
    }
    state.shown = { restore };
    state.searchEnds = { start: { ...startC, label: startQ }, end: { ...endC, label: endQ }, via };
    // The demo button is for the empty app only.
    hideOnboardingButton(true);
    // Whatever moves the map's top edge goes before the fit, which frames
    // the route in the room left. The form folds onto its line, filled
    // first: it gets focus, and its text sets its height. Not the demo: its
    // note points at the fields.
    if (!demo) {
      summarize(tDate);
      showFormSummary();
    }
    // The install banner, on the first search that gets this far.
    notifySearchSucceeded();
    renderAt(tDate, { fit: true });
    // From the first frame, not once the weather lands.
    if (route && !single) selectRoute(route);
    // Here, not where the sunrise jump is built: buildRoutes can still throw
    // before the note is ever seen.
    if (night) track('sunrise_jump', { stage: 'shown' });
    // Captured now: the search event fires later, after vegetation.
    msToFirstRender = Math.round(performance.now() - searchStart);
  }

  function applyWeather(hourly: HourlyWeather) {
    hourlyWeather = hourly;
    // No renderAt: weather changes neither scores nor the map.
    updateWeatherInfo(currentInstant);
    selectRoute(single ? 'sunny' : preferredSide());
  }

  // What this walk is after: the link's choice, else the weather's guess.
  const preferredSide = () => (route ?? preselectTab({
    altDeg: sun.altDeg,
    // The searched instant, not a scrubbed one.
    temperature: weatherAt(hourlyWeather, tDate)?.temperature ?? null,
    month: tDate.getUTCMonth(),
    lat: midLat,
  })) as 'sunny' | 'shady';

  // One sentence for screen readers, once per search: each route's share and
  // duration, as the panel shows them.
  function announceResult() {
    if (!ranked) return;
    const { sunny, shady } = ranked;
    const howLong = (rt: typeof sunny) => { const spot = spotOf(rt); return spot ? meetTimes(spot) : fmtDur(rt.duration); };
    const sunPct = Math.round(sunny.sunScore * 100);
    if (night) {
      announce(`${nightNote} ${howLong(sunny)}.`);
    } else if (single) {
      announce(`${tr('single_route_note')} ${tr('label_sun')} ${sunPct}\u00a0%, ${fmtDur(sunny.duration)}.`);
    } else {
      const shadePct = 100 - Math.round(shady.sunScore * 100);
      announce(`${tr('tab_sunny')}, ${tr('label_sun')} ${sunPct}\u00a0%, ${howLong(sunny)}. `
        + `${tr('tab_shady')}, ${tr('label_shade')} ${shadePct}\u00a0%, ${howLong(shady)}.`);
    }
  }

  // Sunrise to sunset. Minutes are offsets from the searched time, which
  // sidesteps DST parsing.
  function startScrubber() {
    if (night) {
      hideScrubber();
      return;
    }
    const initialMinutes = minutesInZone(tDate, destTz);
    // One 'scrub' per search, on the first drag: a marker click isn't one.
    let scrubbed = false;
    showScrubber({
      min: minutesInZone(sunTimes.sunrise, destTz),
      max: minutesInZone(sunTimes.sunset, destTz),
      value: initialMinutes,
      label: fmtHm(initialMinutes),
      mark: eclipseDay
        ? { minutes: ECLIPSE_2026.maxMin, label: tr('eclipse_max_label', { time: fmtHm(ECLIPSE_2026.maxMin) }) }
        : null,
    }, (minutes: number, source?: string) => {
      if (source !== 'mark' && !scrubbed) {
        scrubbed = true;
        track('scrub');
      }
      // So the vegetation pass re-renders where the user scrubbed to.
      currentInstant = new Date(tDate.getTime() + (minutes - initialMinutes) * 60_000);
      // The departure popover shows the instant on screen, and searching
      // from it again keeps that instant.
      input('inp-date').value = dateValueInZone(currentInstant, destTz);
      input('inp-time').value = formatTimeInZone(currentInstant, destTz);
      renderAt(currentInstant);
      setScrubberLabel(fmtHm(minutes));
      reselectActiveRoute();
    });
    scrubberShown = true;
  }

  // A newer search hid the drawer and the scrubber while it loaded, then
  // failed. These routes are still the ones on the map: what goes with them
  // comes back, and the departure fields return to the instant on screen.
  function restore() {
    state.onboarding = demo;
    showOnboardingNote(demo);
    el('results').classList.add('on');
    if (scrubberShown) reshowScrubber();
    setMode(spots ? 'meet' : loop ? 'loop' : 'route');
    if (loop) state.loop = loop;
    restoreStop(via);
    input('inp-date').value = dateValueInZone(currentInstant, destTz);
    input('inp-time').value = formatTimeInZone(currentInstant, destTz);
  }

  function applyVegetation(vegRes: VegetationResult) {
    trees = vegRes.trees;
    forests = vegRes.forests;
    vegStatus = vegRes.status;
    vegUpstream = vegRes.upstream;
    updateHeightNote();
    renderAt(currentInstant);
    reselectActiveRoute();
  }

  // The routes over the whole day, once the trees are in: nothing waits on it.
  // The rest of the day goes first, for the advice; the ribbon needs it all.
  async function scoreDay() {
    // Without buildings, everything would look sunny.
    if (night || buildingsStatus === 'failed') return;
    const from = tDate.getTime();
    // A task, not a microtask: taps and drags get in between.
    const options = { pause: () => new Promise(resolve => setTimeout(resolve)), stale };
    const score = (instants: number[]) => {
      if (spots) {
        // The two spots of each instant stand for the routes: what counts is
        // the time spent there.
        const known = new Map<number, ReturnType<typeof meetingsAt>>();
        return scoreDepartures([{ goal: 'sunny', duration: STAY_S }, { goal: 'shady', duration: STAY_S }], instants, {
          scoreAt: ({ goal }: { goal: 'sunny' | 'shady' }, t: number) => {
            if (!known.has(t)) known.set(t, meetingsAt(new Date(t)));
            return known.get(t)![goal].sun;
          },
          ...options,
        });
      }
      const scorers = new Map(instants.map(t => [t, scorerAt(new Date(t))]));
      return scoreDepartures(routes, instants, {
        scoreAt: (rt: (typeof routes)[number], t: number) => scorers.get(t)!(rt).score,
        ...options,
      });
    };
    const ahead = await score(departureInstants(from, sunTimes.sunset.getTime()));
    if (!ahead) return;
    adviseDeparture(ahead);
    const before = await score(quarterHours(sunTimes.sunrise.getTime(), from - 1));
    if (!before) return;
    setSunRibbon([...before, ...ahead], t => minutesInZone(new Date(t), destTz), activeRoute());
  }

  // When to leave, from the searched instant to sunset. The line shows only if
  // there is one. Not the demo, whose note is already there, nor a departure
  // in the past.
  function adviseDeparture(rows: NonNullable<Awaited<ReturnType<typeof scoreDepartures>>>) {
    const age = Date.now() - tDate.getTime();
    if (demo || age > NOW_TOLERANCE_MS) return;
    // Too far off for a forecast, the sun alone decides. One that should be
    // there and isn't could hide an overcast sky.
    const forecast = isForecastable(tDate);
    const usable = (t: number) => {
      const at = new Date(t);
      if (getSun(at, midLat, midLng).altDeg < GRAZING_SUN_DEG) return false;
      return !forecast || (weatherAt(hourlyWeather, at)?.cloudCover ?? 100) < OVERCAST_PCT;
    };
    const pick = (goal: 'sunny' | 'shady') => pickDeparture(rows, goal, { usable, isNow: Math.abs(age) <= NOW_TOLERANCE_MS });
    // One route: there is no tab to follow, so the weather's guess stands in.
    const sunnyGoal = single ? preferredSide() : 'sunny';
    setDepartAdvice({ sunny: pick(sunnyGoal), shady: pick('shady'), sunnyGoal }, destTz, activeRoute());
  }

  const bestAt = (at: Date) => {
    const scoreOf = scorerAt(at);
    const scores = routes.map((rt: (typeof routes)[number]) => scoreOf(rt).score);
    return { sunny: Math.max(...scores), shady: Math.min(...scores) };
  };

  // What the stop changes, in points: more sun on the sunniest route, more
  // shade on the shadiest. Nothing to compare with when the trip was never
  // searched without it, a shared link for one.
  function stopGain() {
    const same = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => a.lat === b.lat && a.lng === b.lng;
    const direct = state.directTrip;
    if (!direct || !same(direct.start, startC) || !same(direct.end, endC)) return {};
    const before = direct.bestAt(currentInstant), after = bestAt(currentInstant);
    return {
      sun_gain: Math.round((after.sunny - before.sunny) * 100),
      shade_gain: Math.round((before.shady - after.shady) * 100),
    };
  }

  // What the loop, the stop or the meeting gave. The failures are in `search`,
  // which carries the same flags.
  function reportFeature() {
    if (!ranked) return;
    const { sunny, shady } = ranked;
    const shown = activeRoute() === 'shady' ? shady : sunny;
    const minutes = (s: number) => Math.round(s / 60);
    // No sun at night, and none to trust without the buildings.
    const lit = !night && buildingsStatus !== 'failed';
    const levels = lit
      ? { sun: Math.round(sunny.sunScore * 100), shade: 100 - Math.round(shady.sunScore * 100) }
      : { night };
    // Missing trees would pass for a gain, or hide one.
    const comparable = lit && vegStatus === 'ok';
    if (comparable && !viaC && !spots) state.directTrip = { start: startC, end: endC, bestAt };
    if (loop) track('loop', { stage: 'shown', minutes: loop, walk: minutes(shown.duration), loops: routes.length, ...levels });
    if (viaC) track('via', { stage: 'shown', ...levels, ...(comparable ? stopGain() : {}) });
    const spot = spotOf(shown);
    if (spot) track('meet', { stage: 'shown', gap: minutes(Math.abs(spot.fromStart - spot.fromEnd)), ...levels });
  }

  // Once per search: right away at night, else once vegetation settles and
  // status and delta are final.
  function reportSearch() {
    track('search', {
      status: heightState,
      source: buildingsSource,
      country: startC.countryCode,
      buildings: buildings.length,
      ms: msToFirstRender,
      night, single,
      delta,
      ...(loop ? { loop } : {}),
      ...(viaC ? { via: true } : {}),
      ...(spots ? { meet: true } : {}),
      ...(vegUpstream ? { upstream: vegUpstream } : {}),
      // A blocked network, an HTTP status or our deadline: only on failure.
      ...(buildingsCause ? { cause: buildingsCause } : {}),
      // The demo is the same search for everyone: kept apart from real ones.
      ...(demo ? { onboarding: true } : {}),
    });
    reportFeature();
  }

  return { showFirst, applyWeather, announceResult, startScrubber, applyVegetation, reportSearch, scoreDay };
}
