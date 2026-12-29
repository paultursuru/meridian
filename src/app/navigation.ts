import { clearDepartAdvice } from './departAdvice';
import { reverseGeocode } from '../lib/geocode.js';
import { parseShareQuery } from '../lib/share.js';
import { ONBOARDING } from '../lib/onboarding.js';
import { hideResults, hideScrubber, showQualityNote, setStatus } from '../lib/ui.js';
import { tr } from '../lib/i18n.js';
import { track } from '../lib/analytics.js';
import { map, mapLoaded } from './mapApi';
import { el, input, button } from './dom';
import { state, urlHasSearch, type Mode } from './state';
import { field, applyPlace, emptyField, resetFields, fieldStates, restoreFields, setMode } from './fields';
import { setDepartureNow, closeDepartPopover } from './departure';
import { hideAppDescription, showOnboardingNote, hideOnboardingButton, type DemoEntry } from './intro';
import { resetSunInfo } from './sunInfo';
import { resetHourBadges } from './hourBadges';
import { hideFormSummary, openForm } from './formSummary';
import { isAboutOpen, closeAbout } from './aboutDrawer';
import { handleSearch, setSearchBusy } from './search';

const searching = () => button('search-btn').disabled;

// Shared link, or Forward onto a search entry. False without a complete
// search in the URL; a partial one still fills what it has.
export async function restoreFromUrl(): Promise<boolean> {
  const search = location.search;
  const shared = parseShareQuery(search);
  if (shared.date) input('inp-date').value = shared.date;
  if (shared.time) input('inp-time').value = shared.time;
  if (shared.start) applyPlace('start', shared.start);
  if (shared.end)   applyPlace('end', shared.end);
  if (shared.via)   applyPlace('via', shared.via);
  setMode(shared.via ? 'route' : shared.meet ? 'meet' : shared.loop ? 'loop' : 'route');
  if (!shared.start || !shared.end) return false;
  // Links carry no country: resolve it so a Swiss link uses swisstopo.
  state.restoring = true;
  const country = (p: { lat: number; lng: number }) => reverseGeocode(p.lat, p.lng).then(r => r.countryCode).catch(() => undefined);
  const [startCC, endCC, viaCC] = await Promise.all([country(shared.start), country(shared.end), shared.via && country(shared.via)]);
  state.restoring = false;
  // Back again meanwhile: running it now would push an unwanted entry.
  if (location.search !== search) return true;
  field('start').setPlace({ ...shared.start, countryCode: startCC });
  field('end').setPlace({ ...shared.end, countryCode: endCC });
  if (shared.via) field('via').setPlace({ ...shared.via, countryCode: viaCC ?? undefined });
  if (shared.onboarding) track('onboarding', { via: 'link' });
  handleSearch({ onboarding: shared.onboarding, route: shared.route, loop: shared.loop });
  return true;
}

// Run like a typed search, so Back returns to the empty app. Already Swiss:
// no reverse geocode.
export function startOnboarding(via: DemoEntry = 'button') {
  track('onboarding', { via });
  setMode('route');
  input('inp-date').value = ONBOARDING.date;
  input('inp-time').value = ONBOARDING.time;
  applyPlace('start', { ...ONBOARDING.start, label: tr('onboarding_from') }, { pan: false });
  applyPlace('end', { ...ONBOARDING.end, label: tr('onboarding_to') }, { pan: false });
  handleSearch({ onboarding: true });
}

// Back from a search, without a reload. The map view stays, and focus
// stays out of the fields so no keyboard pops up.
export function resetSearch() {
  // A search still in flight, and any vegetation pass, is now stale.
  state.searchGeneration++;
  state.shown = null;
  // Out of the demo too: its note and date go, the button comes back.
  state.onboarding = false;
  state.loop = null;
  setMode('route');
  hideAppDescription();
  showOnboardingNote(false);
  closeDepartPopover();
  hideOnboardingButton(false);
  // Back can land while a search still waits on the map.
  if (mapLoaded()) map.clearMap();
  resetFields();
  setDepartureNow();
  hideResults();
  hideScrubber();
  clearDepartAdvice();
  hideFormSummary();
  showQualityNote(null);
  setStatus(null);
  // Rather than waiting on the upstreams of a search that no longer counts.
  setSearchBusy(false);
  resetSunInfo();
  resetHourBadges();
}

// Off the search's history entry, so Back then leaves the app. Landed on as
// a link, there is none underneath: the entry becomes the empty app's.
function dropSearchEntry() {
  if (state.searchEntryPushed) {
    state.skipNextPop = true;
    history.back();
  } else {
    history.replaceState(null, '', location.pathname);
  }
}

// Typing leaves the demo for the empty app.
export function leaveOnboarding() {
  if (!state.onboarding) return;
  resetSearch();
  dropSearchEntry();
}

// A point changed with routes on screen: they stop matching the fields, so
// the search goes, as the demo does. A point from the map starts a new trip,
// and the other field goes too. A suggestion or a locate button corrects one
// end: the other stays, pinned, and so does the time.
// `loading`: a search that has drawn nothing yet goes too.
export function leaveSearch({ keepOther, loading = false }: { keepOther: boolean; loading?: boolean }) {
  if (!state.shown && !(loading && (state.restoring || searching()))) return;
  const kept = keepOther
    ? { fields: fieldStates(), date: input('inp-date').value, time: input('inp-time').value }
    : null;
  const resolved = state.searchEnds;
  const { mode } = state;
  resetSearch();
  setMode(mode);
  // A first search gets its entry with its first frame: maybe none yet.
  if (urlHasSearch()) dropSearchEntry();
  if (!kept) return;
  restoreFields(kept.fields, resolved);
  // It repeated the old start.
  if (mode === 'loop') emptyField('end');
  input('inp-date').value = kept.date;
  input('inp-time').value = kept.time;
}

// A form chosen in the header's menu. Between a trip and a meeting the two
// places stay, and a search on screen is run again as the other. A stroll has
// one place: the search goes, its start stays.
export function openMode(mode: Mode) {
  leaveOnboarding();
  // It explains the trip's form, to someone who has found the menu.
  hideAppDescription();
  if (mode === state.mode) {
    openForm();
    return;
  }
  if (mode === 'meet') track('meet', { stage: 'clicked' });
  const start = input('inp-start').value.trim();
  // A loop's end repeats its start, stop or not: the other place is to be given.
  const onePlace = [mode, state.mode].includes('loop') || !!state.loop || (!!start && start === input('inp-end').value.trim());
  if (onePlace) {
    leaveSearch({ keepOther: true, loading: true });
    state.loop = null;
    emptyField('end');
  }
  setMode(mode);
  const empty = (['inp-start', 'inp-end'] as const).find(id => !input(id).value.trim());
  if (mode === 'meet' && empty) input(empty).focus();
  else if (mode === 'meet' || (mode === 'route' && !empty && (state.shown || searching()))) handleSearch();
  else openForm();
}

// Back peels one layer per press: the about panel, then the search. The
// results drawer has no entry, it has its own gesture.
// The URL tells where Back landed, never event.state: renderAt's
// replaceState(null) wipes it on every scrub. A search entry with nothing
// on screen means Forward.
export function initNavigation() {
  window.addEventListener('popstate', () => {
    // leaveOnboarding's own step back: the app is already reset.
    if (state.skipNextPop) {
      state.skipNextPop = false;
      return;
    }
    // No entry of its own, but a Back shouldn't leave it hanging open.
    closeDepartPopover();
    if (isAboutOpen()) {
      closeAbout();
      return;
    }
    const inUrl = urlHasSearch();
    if (!inUrl && state.shown) {
      // loading: a search runs (read before the reset frees the button) and
      // nothing is drawn yet.
      const loading = searching() && !el('results').classList.contains('on');
      track('back_reset', { loading });
      resetSearch();
    } else if (inUrl && !state.shown && !state.restoring) {
      restoreFromUrl();
    }
  });
}
