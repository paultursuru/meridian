import { reverseGeocode } from '../lib/geocode.js';
import { geoError } from '../lib/errors.js';
import { getPosition } from '../lib/geolocation.js';
import { saveLastPosition } from '../lib/lastPosition.js';
import { setStatus, showToast } from '../lib/ui.js';
import { tr } from '../lib/i18n.js';
import { track } from '../lib/analytics.js';
import { button, input, el, type Place } from './dom';
import { state } from './state';
import { applyPlace, mirrorStart } from './fields';
import { setDepartureNow } from './departure';
import { initHeaderMenu } from './headerMenu';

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

// From where the user stands, or from the typed start when the browser won't
// say where that is.
async function startLoop(minutes: number, onSearch: (loop: number) => void) {
  const generation = state.searchGeneration;
  setStatus(tr('geo_loading'));
  try {
    const here = await herePlace();
    // Another search started, or Back, while the browser was locating.
    if (generation !== state.searchGeneration) return;
    applyPlace('start', here, { pan: false });
  } catch (err: unknown) {
    if (generation !== state.searchGeneration) return;
    setStatus(null);
    track('geo_error', { code: geoError(err).code, source: 'loop' });
    if (!input('inp-start').value.trim()) {
      showToast(tr('loop_needs_start'));
      input('inp-start').focus();
      return;
    }
  }
  mirrorStart();
  onSearch(minutes);
}

// The header's menu: a stroll from here, or meeting someone halfway.
// onLoopStart runs before a stroll: it takes the app out of the demo.
export function initActionsMenu(
  { onLoopStart, onLoop, onMeet }: { onLoopStart: () => void; onLoop: (loop: number) => void; onMeet: () => void },
) {
  const close = initHeaderMenu('actions');
  button('meet-btn').addEventListener('click', () => {
    close();
    button('actions-btn').focus();
    onMeet();
  });
  let locating = false;
  el('loop-options').addEventListener('click', async (e) => {
    const choice = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-minutes]');
    if (!choice) return;
    close();
    button('actions-btn').focus();
    if (locating) return;
    locating = true;
    const minutes = Number(choice.dataset.minutes);
    track('loop', { stage: 'clicked', minutes });
    onLoopStart();
    setDepartureNow();
    try { await startLoop(minutes, onLoop); }
    finally { locating = false; }
  });
}
