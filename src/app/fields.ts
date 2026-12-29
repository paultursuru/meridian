import { initAutocomplete } from '../lib/autocomplete.js';
import { reverseGeocode } from '../lib/geocode.js';
import { track } from '../lib/analytics.js';
import { tr } from '../lib/i18n.js';
import { map, mapLoaded, viewCenter } from './mapApi';
import { state, type Mode } from './state';
import { el, input, button, type Role, type Autocomplete, type Place } from './dom';

const ac = {} as Record<Role, Autocomplete>;

export const field = (role: Role) => ac[role];

// Only drives the ✕ buttons. Search buttons stay enabled on empty fields:
// one filled without an `input` event (autofill, dictation) must still
// search, and handleSearch says what's missing.
export function syncInputState() {
  for (const role of ROLES) el(`wrap-${role}`).classList.toggle('has-value', !!input(`inp-${role}`).value.trim());
}

// The stop's field only shows once a stop is asked for.
function showStop(on: boolean) {
  el('wrap-via').hidden = !on;
  button('add-via').hidden = on;
}

function closeStop() {
  ac.via.clear();
  pickToken.via++;
  if (mapLoaded()) map.clearPreviewPin('via');
  showStop(false);
}

// Which form the panel shows. The body's class drives what changes with it
// (main.css): a meeting has two starts, no stop, no swap, no arrival pin; a
// stroll has a start and its durations. The end field is left as it is.
export function setMode(mode: Mode) {
  state.mode = mode;
  document.body.classList.toggle('meet', mode === 'meet');
  document.body.classList.toggle('loop', mode === 'loop');
  el('wrap-end').querySelector('.input-label')!.textContent = tr(mode === 'meet' ? 'label_end_meet' : 'label_end');
  for (const choice of el('actions-menu').querySelectorAll<HTMLElement>('[data-mode]')) {
    if (choice.dataset.mode === mode) choice.setAttribute('aria-current', 'true');
    else choice.removeAttribute('aria-current');
  }
  if (mode !== 'route') closeStop();
}

// Bias a lookup towards the other endpoint once resolved, else the map.
export const searchAnchor = (other: Role) => ac[other].getPlace() ?? viewCenter();

// Fills a field with a resolved place and pins it on the map. Before the map
// has loaded, pinFilledFields pins it once it has.
export function applyPlace(role: Role, place: Place, pinOptions?: { pan?: boolean }) {
  ac[role].setPlace(place);
  if (role === 'via') {
    setMode('route');
    showStop(true);
  }
  if (mapLoaded()) map.setPreviewPin(role, place, pinOptions);
  syncInputState();
}

const ROLES: Role[] = ['start', 'via', 'end'];

export const anyFieldFilled = () => ROLES.some(role => ac[role].getPlace());

// Pins what the fields got before the map loaded: a suggestion picked, a
// shared link restoring. A single place is shown, as picking it would have;
// with more, a search is next and frames them all.
export function pinFilledFields() {
  const filled = ROLES.filter(role => ac[role].getPlace());
  for (const role of filled) map.setPreviewPin(role, ac[role].getPlace()!, { pan: filled.length === 1 });
}

// A point picked on the map (openPickPopup in map.js). The coordinates fill
// the field at once so the point is usable, then the address replaces them.
// A failed lookup keeps them, with no country: a Swiss route uses Overpass.
const pickToken = { start: 0, end: 0, via: 0 };

async function fillFromMap(role: Role, lat: number, lng: number) {
  const token = ++pickToken[role];
  applyPlace(role, { lat, lng, label: `${lat.toFixed(5)}, ${lng.toFixed(5)}` }, { pan: false });
  track('point_picked', { role, method: 'map' });
  try {
    const { short, countryCode } = await reverseGeocode(lat, lng);
    // Dropped if a newer pick on this field has started.
    if (token !== pickToken[role]) return;
    ac[role].setPlace({ lat, lng, label: short, countryCode });
    syncInputState();
  } catch { /* the coordinates stay in the field */ }
}

// A stop picked on the map joins the trip on screen, which is searched again
// at the same time of day. Without one, it only waits in its field.
async function addStop(lat: number, lng: number, onStopChange: () => void) {
  const generation = state.searchGeneration;
  await fillFromMap('via', lat, lng);
  // Another search started, or Back, during the lookup.
  if (state.shown && generation === state.searchGeneration && ac.via.getPlace()) onStopChange();
}

function removeStop(onStopChange: () => void) {
  const searched = state.shown && state.searchEnds?.via;
  closeStop();
  button('add-via').focus();
  // From a point back to itself with no stop and no duration: nothing to ask.
  const nowhere = input('inp-start').value.trim() === input('inp-end').value.trim() && !state.loop;
  if (searched && !nowhere) onStopChange();
}

// The search that changed the stop failed, and the routes it was to replace
// are back. Text still to be resolved stays, to be corrected.
export function restoreStop(via: Place | null) {
  if (input('inp-via').value.trim() && !ac.via.getPlace()) return;
  closeStop();
  if (!via) return;
  ac.via.setPlace(via);
  showStop(true);
  syncInputState();
}

export function emptyField(role: 'start' | 'end') {
  ac[role].clear();
  // A reverse geocode still running for a map pick must not refill it.
  pickToken[role]++;
  if (mapLoaded()) map.clearPreviewPin(role);
  syncInputState();
}

// A loop ends where it starts: the end field, hidden, says so to the search.
export function mirrorStart() {
  ac.end.setState(ac.start.getState());
  if (mapLoaded()) map.clearPreviewPin('end');
  syncInputState();
}

let swapAngle = 0;
function swapEndpoints() {
  const a = ac.start.getState();
  const b = ac.end.getState();
  ac.start.setState(b);
  ac.end.setState(a);
  if (mapLoaded()) map.swapPreviewPins();
  syncInputState();
  // Accumulate the angle so the transition replays in full on every click.
  swapAngle += 180;
  el('swap-btn').querySelector<HTMLElement>('.swap-ico')!
    .style.transform = `rotate(${swapAngle}deg)`;
}

export const fieldStates = () => ({ start: ac.start.getState(), end: ac.end.getState(), via: ac.via.getState() });

// Puts back what fieldStates took, pins included. No pan: the map stays on
// the trip the user was looking at. `resolved`: where the search found each
// end, for a typed one still reading as it did then.
export function restoreFields(states: ReturnType<typeof fieldStates>, resolved: Record<Role, Place | null> | null) {
  for (const role of ROLES) {
    ac[role].setState(states[role]);
    const found = resolved?.[role];
    if (!ac[role].getPlace() && found && states[role].value === found.label) ac[role].setPlace(found);
    const place = ac[role].getPlace();
    if (place && mapLoaded()) map.setPreviewPin(role, place, { pan: false });
  }
  showStop(!!states.via.value);
  syncInputState();
}

export function resetFields() {
  ac.start.clear();
  ac.end.clear();
  closeStop();
  // A reverse geocode still running for a map pick must not refill a field.
  pickToken.start++;
  pickToken.end++;
  syncInputState();
}

// onPlaceChange runs before a field takes a new point, while the old routes
// may still be on screen (leaveSearch).
type PlaceChange = (opts: { keepOther: boolean }) => void;

export function initFields(
  { onSubmit, onFocus, onPlaceChange, onStopChange }:
  { onSubmit: () => void; onFocus: () => void; onPlaceChange: PlaceChange; onStopChange: () => void },
) {
  const onSelect = (role: Role) => (p: { lat: number; lng: number }) => {
    onPlaceChange({ keepOther: true });
    if (mapLoaded()) map.setPreviewPin(role, p);
    syncInputState();
  };
  ac.start = initAutocomplete(input('inp-start'), { onSelect: onSelect('start'), getAnchor: () => searchAnchor('end') });
  ac.end   = initAutocomplete(input('inp-end'),   { onSelect: onSelect('end'),   getAnchor: () => searchAnchor('start') });
  ac.via   = initAutocomplete(input('inp-via'),   { onSelect: onSelect('via'),   getAnchor: () => searchAnchor('start') });
  ROLES.forEach(role => input(`inp-${role}`).addEventListener('input', syncInputState));
  syncInputState();

  window.addEventListener('map-point-picked', (e: Event) => {
    const { role, lat, lng } = (e as CustomEvent<{ role: Role; lat: number; lng: number }>).detail;
    if (role === 'via') {
      addStop(lat, lng, onStopChange);
      return;
    }
    onPlaceChange({ keepOther: false });
    fillFromMap(role, lat, lng);
  });
  (['start', 'end'] as const).forEach(role => button(`clear-${role}`).addEventListener('click', () => {
    emptyField(role);
    input(`inp-${role}`).focus();
  }));
  button('clear-via').addEventListener('click', () => removeStop(onStopChange));
  button('add-via').addEventListener('click', () => {
    // As focusing any field does: first, since it closes this one.
    onFocus();
    showStop(true);
    input('inp-via').focus();
  });
  button('swap-btn').addEventListener('click', swapEndpoints);
  // After initAutocomplete: its own Enter handler, bound first, stops this one
  // when Enter picks a highlighted suggestion. While a search runs, Enter is
  // as inert as the button it stands for.
  ROLES.forEach(role => input(`inp-${role}`).addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || button('search-btn').disabled) return;
    // onSubmit may focus a button, which this same key would then press.
    e.preventDefault();
    onSubmit();
  }));
  ROLES.forEach(role => input(`inp-${role}`).addEventListener('focus', onFocus));
}
