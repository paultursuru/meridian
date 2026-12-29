import { reverseGeocode } from '../lib/geocode.js';
import { geoError } from '../lib/errors.js';
import { getPosition } from '../lib/geolocation.js';
import { saveLastPosition } from '../lib/lastPosition.js';
import { setStatus, showToast } from '../lib/ui.js';
import { tr } from '../lib/i18n.js';
import { track } from '../lib/analytics.js';
import { input, el, type Place } from './dom';
import { state } from './state';
import { applyPlace, emptyField, field } from './fields';
import { isLastKnownStart } from './geo';
import { setDepartureNow } from './departure';

// The stroll's form: a start, and three durations that each launch the search.

const startEmpty = () => !input('inp-start').value.trim();

async function herePlace(): Promise<Place> {
  const { coords: { latitude: lat, longitude: lng } } = await getPosition(10000);
  saveLastPosition(lat, lng);
  try {
    const { short: label, countryCode } = await reverseGeocode(lat, lng);
    return { lat, lng, label, countryCode };
  } catch {
    // The position is enough to walk from, the address is only its label.
    return { lat, lng, label: `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
  }
}

// As the form opens: only a position already granted, so no prompt, and a
// fresh one, since the last one saved may be from another town.
export async function prefillLoopStart() {
  if (isLastKnownStart()) emptyField('start');
  if (!startEmpty()) return;
  const generation = state.searchGeneration;
  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (status?.state !== 'granted') return;
    const here = await herePlace();
    // The user moved on while the browser was locating.
    if (generation !== state.searchGeneration || state.mode !== 'loop' || !startEmpty()) return;
    applyPlace('start', here);
  } catch {
    // No Permissions API (older Safari), or no fix: a duration asks for it.
  }
}

// Which tap is waiting for the position, 0 for none. The last one wins: a
// permission prompt left unanswered never comes back, and must not hold the
// durations once a start is typed.
let locating = 0;
let taps = 0;

// Another form was chosen: the tap that waited is dropped, with its message.
export function stopLocating() {
  if (!locating) return;
  locating = 0;
  setStatus(null);
}

// From the start in the field, or from where the user stands without one.
async function startLoop(minutes: number, onSearch: (loop: number) => void) {
  const tap = ++taps;
  locating = 0;
  if (startEmpty()) {
    locating = tap;
    const generation = state.searchGeneration;
    setStatus(tr('geo_loading'));
    let here: Place | null = null;
    try {
      here = await herePlace();
    } catch (err: unknown) {
      track('geo_error', { code: geoError(err).code, source: 'loop' });
    }
    if (tap !== locating) return;
    locating = 0;
    // Another search started, or Back, while the browser was locating.
    if (generation !== state.searchGeneration) return;
    setStatus(null);
    if (startEmpty()) {
      if (!here) {
        showToast(tr('loop_needs_start'));
        input('inp-start').focus();
        return;
      }
      applyPlace('start', here, { pan: false });
    } else if (!field('start').getPlace()) {
      // Being typed: the user launches it once done.
      return;
    }
  }
  setDepartureNow();
  onSearch(minutes);
}

export function initLoopForm({ onLoop }: { onLoop: (loop: number) => void }) {
  el('loop-options').addEventListener('click', (e) => {
    const choice = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-minutes]');
    if (!choice) return;
    const minutes = Number(choice.dataset.minutes);
    track('loop', { stage: 'clicked', minutes });
    startLoop(minutes, onLoop);
  });
}
