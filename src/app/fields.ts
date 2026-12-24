import { initAutocomplete } from '../lib/autocomplete.js';
import { reverseGeocode } from '../lib/geocode.js';
import { track } from '../lib/analytics.js';
import { map, mapLoaded, viewCenter } from './mapApi';
import { el, input, button, type Role, type Autocomplete, type Place } from './dom';

const ac = {} as Record<Role, Autocomplete>;

export const field = (role: Role) => ac[role];

// Only drives the ✕ buttons. Search buttons stay enabled on empty fields:
// one filled without an `input` event (autofill, dictation) must still
// search, and handleSearch says what's missing.
export function syncInputState() {
  const sVal = input('inp-start').value.trim();
  const eVal = input('inp-end').value.trim();
  input('inp-start').closest('.input-wrap')!.classList.toggle('has-value', !!sVal);
  input('inp-end').closest('.input-wrap')!.classList.toggle('has-value', !!eVal);
}

// Bias a lookup towards the other endpoint once resolved, else the map.
export const searchAnchor = (other: Role) => ac[other].getPlace() ?? viewCenter();

// Fills a field with a resolved place and pins it on the map. Before the map
// has loaded, pinFilledFields pins it once it has.
export function applyPlace(role: Role, place: Place, pinOptions?: { pan?: boolean }) {
  ac[role].setPlace(place);
  if (mapLoaded()) map.setPreviewPin(role, place, pinOptions);
  syncInputState();
}

const ROLES: Role[] = ['start', 'end'];

export const anyFieldFilled = () => ROLES.some(role => ac[role].getPlace());

// Pins what the fields got before the map loaded: a suggestion picked, a
// shared link restoring. A single place is shown, as picking it would have;
// with two, a search is next and frames them both.
export function pinFilledFields() {
  const filled = ROLES.filter(role => ac[role].getPlace());
  for (const role of filled) map.setPreviewPin(role, ac[role].getPlace()!, { pan: filled.length === 1 });
}

// A point picked on the map (openPickPopup in map.js). The coordinates fill
// the field at once so the point is usable, then the address replaces them.
// A failed lookup keeps them, with no country: a Swiss route uses Overpass.
const pickToken = { start: 0, end: 0 };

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

function clearField(role: Role) {
  ac[role].clear();
  if (mapLoaded()) map.clearPreviewPin(role);
  syncInputState();
  input(`inp-${role}`).focus();
}

// A loop ends where it starts: the end field says so, with a single pin.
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

export const fieldStates = () => ({ start: ac.start.getState(), end: ac.end.getState() });

// Puts back what fieldStates took, pins included. No pan: the map stays on
// the trip the user was looking at. `resolved`: where the search found each
// end, for a typed one still reading as it did then.
export function restoreFields(states: ReturnType<typeof fieldStates>, resolved: Record<Role, Place> | null) {
  for (const role of ROLES) {
    ac[role].setState(states[role]);
    const found = resolved?.[role];
    if (!ac[role].getPlace() && found && states[role].value === found.label) ac[role].setPlace(found);
    const place = ac[role].getPlace();
    if (place && mapLoaded()) map.setPreviewPin(role, place, { pan: false });
  }
  syncInputState();
}

export function resetFields() {
  ac.start.clear();
  ac.end.clear();
  // A reverse geocode still running for a map pick must not refill a field.
  pickToken.start++;
  pickToken.end++;
  syncInputState();
}

// onPlaceChange runs before a field takes a new point, while the old routes
// may still be on screen (leaveSearch).
type PlaceChange = (opts: { keepOther: boolean }) => void;

export function initFields(
  { onSubmit, onFocus, onPlaceChange }: { onSubmit: () => void; onFocus: () => void; onPlaceChange: PlaceChange },
) {
  const onSelect = (role: Role) => (p: { lat: number; lng: number }) => {
    onPlaceChange({ keepOther: true });
    if (mapLoaded()) map.setPreviewPin(role, p);
    syncInputState();
  };
  ac.start = initAutocomplete(input('inp-start'), { onSelect: onSelect('start'), getAnchor: () => searchAnchor('end') });
  ac.end   = initAutocomplete(input('inp-end'),   { onSelect: onSelect('end'),   getAnchor: () => searchAnchor('start') });
  ROLES.forEach(role => input(`inp-${role}`).addEventListener('input', syncInputState));
  syncInputState();

  window.addEventListener('map-point-picked', (e: Event) => {
    const { role, lat, lng } = (e as CustomEvent<{ role: Role; lat: number; lng: number }>).detail;
    onPlaceChange({ keepOther: false });
    fillFromMap(role, lat, lng);
  });
  ROLES.forEach(role => button(`clear-${role}`).addEventListener('click', () => clearField(role)));
  button('swap-btn').addEventListener('click', swapEndpoints);
  // After initAutocomplete: its own Enter handler, bound first, stops this one
  // when Enter picks a highlighted suggestion. While a search runs, Enter is
  // as inert as the button it stands for.
  ROLES.forEach(role => input(`inp-${role}`).addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !button('search-btn').disabled) onSubmit();
  }));
  ROLES.forEach(role => input(`inp-${role}`).addEventListener('focus', onFocus));
}
