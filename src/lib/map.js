import L from 'leaflet';
import leafletCss from 'leaflet/dist/leaflet.css?inline';
import { collapseDrawer, bottomOverlayPx, leftOverlayPx, topOverlayPx, syncMapTop, mapInsetTopPx, SIDE_PANEL_MQ } from './ui.js';
import { FIT_MAX_ZOOM, FIT_PADDING, clampFitPadding } from './mapFit.js';
import { LABEL_BOX, labelAnchors } from './routeLabels.js';
import { shadeColor } from './shadeColor.js';
import { tr } from './i18n.js';
import { browserInitialView } from './initialView.js';
import { track } from './analytics.js';
import { STADIA_STYLE, FALLBACK_STYLE, RASTER_TILES, RASTER_ATTRIBUTION, refusal, tuneFallback }
  from './basemap.js';
import targetIcon from '../icons/target.svg?raw';

// Ahead of our own stylesheet, so main.css still wins.
function insertMapCss(css) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.insertBefore(style, document.head.querySelector('link[rel="stylesheet"], style'));
}

// 278 KB gzipped, dead weight for a first view the raster tiles draw alone.
// Dynamic so it stays out of the map chunk. Registers L.maplibreGL.
async function loadMaplibre() {
  const [{ setWorkerUrl }, worker, , css] = await Promise.all([
    import('maplibre-gl'),
    // MapLibre 6 looks for its worker next to its own module, which the
    // bundler moves: hand it the worker Vite builds instead.
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
    import('@maplibre/maplibre-gl-leaflet'),
    import('maplibre-gl/dist/maplibre-gl.css?inline'),
  ]);
  setWorkerUrl(worker.default);
  insertMapCss(css.default);
}

let _map = null;
let _glMap = null;
// The basemap the app opens on, until MapLibre draws over it.
let _rasterLayer = null;
// Settles when the vector basemap has drawn, and marks it as asked for.
let _glReady = null;
// Whether the basemap has drawn once, whichever style it ended up on.
let basemapLoaded = false;
// Not the same thing: the raster tiles lift the splash on their own.
let glLoaded = false;
let routeLayers   = [];
let routeLabels   = {};
let markerLayers  = [];
let previewMarkers = { start: null, end: null, via: null };
let hereMarker = null;
// The routes last handed to displayRoutes, and which one the drawer has
// selected. Kept here because the two are drawn differently (see drawRoutes):
// a change of selection is a redraw, and the selection has to survive the
// redraw renderAt does on every scrubber tick.
let drawn = null;
let activeType = 'sunny';

// Breathing room between the route and an overlay covering the top of the map.
const FIT_TOP_GAP = 16;

// The vector basemap's dissolve in over the raster one.
const SWAP_FADE_MS = 450;

// The unselected route. Neutral on purpose: it only has to say "the other
// way", its sun and shade are in its own tab.
const ALT_COLOR = '#7f8391';

// Draws a route as per-segment colored polylines using shade data.
// segShade covers every segment (i → i+1), so each entry maps directly to its two endpoints.
function drawGradientRoute(coords, segShade, weight, onClick) {
  const N = coords.length;

  // Build a shade value [0=sun … 1=shade] for every point by averaging adjacent segment values.
  const ptShade = new Array(N).fill(null);
  for (const { i, shade } of segShade) {
    const val = shade ? 1 : 0;
    for (let j = i; j <= Math.min(i + 1, N - 1); j++) {
      ptShade[j] = ptShade[j] === null ? val : (ptShade[j] + val) / 2;
    }
  }
  for (let j = 0; j < N; j++) {
    if (ptShade[j] === null) ptShade[j] = 0.5;
  }

  const layers = [];

  // Soft dark shadow under the gradient, drawn as a single full-length polyline
  // (not per-segment, to avoid seams at the joints) — needed since switching back
  // to a light basemap made the pale yellow/violet gradient hard to read in direct
  // sunlight. Blurred via the .route-casing CSS class (main.css) rather than a
  // crisp parallel outline, so it reads as a shadow, not a second line. Leaflet's
  // SVG renderer only ever writes known style props (stroke/opacity/width/...) to
  // the path, so `filter` has to go through a class, not an option here.
  // Non-interactive so it never steals clicks from the colored line on top of it
  // or from the map click below.
  const casing = L.polyline(coords.map(([lng, lat]) => [lat, lng]), {
    color: '#444444',
    weight: weight + 3,
    opacity: 0.75,
    lineCap: 'round',
    lineJoin: 'round',
    interactive: false,
    className: 'route-casing',
  });
  layers.push(casing.addTo(_map));

  // Draw each individual sub-segment with the average shade of its two endpoints.
  for (let j = 0; j < N - 1; j++) {
    const t = (ptShade[j] + ptShade[j + 1]) / 2;
    const [lng1, lat1] = coords[j];
    const [lng2, lat2] = coords[j + 1];
    const seg = L.polyline([[lat1, lng1], [lat2, lng2]], {
      color: shadeColor(t),
      weight,
      opacity: 1,
      lineCap: 'round',
      lineJoin: 'round',
      bubblingMouseEvents: false, // keep route clicks from also closing the drawer via the map click below
    });
    // Stopped, not just handled: a click on a route means "show me this one",
    // and letting it through to the map would also collapse the drawer and
    // offer to drop an endpoint on top of the route the user just picked.
    if (onClick) seg.on('click', (ev) => { L.DomEvent.stopPropagation(ev); onClick(); });
    layers.push(seg.addTo(_map));
  }
  return layers;
}

// The unselected route: one plain line under the selected one, which covers
// it wherever the two share a street. Still a way to select it.
function drawAltRoute(coords, onClick) {
  const line = L.polyline(coords.map(([lng, lat]) => [lat, lng]), {
    color: ALT_COLOR,
    weight: 4.5,
    opacity: 0.9,
    lineCap: 'round',
    lineJoin: 'round',
    className: 'route-alt',
    bubblingMouseEvents: false,
  });
  line.on('click', (ev) => { L.DomEvent.stopPropagation(ev); onClick(); });
  return line.addTo(_map);
}

// What says which route is which: a pill in the colour its gradient runs to,
// with the share the drawer shows for it (same rounding as ui.js renderTab).
// Named as in the drawer: the two figures don't count the same thing, and
// the two pastels are hard to tell apart in full sun or without colour.
// Positioned by placeLabels.
function drawRouteLabel(type, rt, active, onClick) {
  const sunPct = Math.round(rt.sunScore * 100);
  const pct = type === 'sunny' ? sunPct : 100 - sunPct;
  const word = tr(type === 'sunny' ? 'label_sun' : 'label_shade');
  const icon = L.divIcon({
    className: 'route-label',
    // No size: the element is a bare anchor, and a size makes Leaflet write
    // width, height and margins inline on it.
    iconSize: null,
    html: `<div class="route-label-pill ${type}${active ? ' active' : ''}" title="${tr('tab_' + type)}">`
      + `<span class="side-dot ${type === 'sunny' ? 'sun' : 'shade'}" aria-hidden="true"></span>${word} ${pct}&nbsp;%</div>`,
  });
  const [lng, lat] = rt.geometry.coordinates[0];
  const marker = L.marker([lat, lng], { icon, keyboard: false, zIndexOffset: active ? 1000 : 0 });
  // Markers don't bubble clicks to the map, so no pick menu opens under it.
  marker.on('click', onClick);
  return marker.addTo(_map);
}

// Where each label goes doesn't depend on the zoom, but whether the two would
// collide does, so this runs again on every zoomend.
function placeLabels() {
  if (!drawn?.shady || !routeLabels.sunny) return;
  const zoom = _map.getZoom();
  const px = (rt) => rt.geometry.coordinates.map(([lng, lat]) => {
    const p = _map.project([lat, lng], zoom);
    return [p.x, p.y];
  });
  const other = activeType === 'sunny' ? 'shady' : 'sunny';
  if (drawn.sunny.spot) {
    placeSpotLabels(other, zoom);
    return;
  }
  // The selected route's label gets first pick of the spots.
  const { a, b } = labelAnchors(px(drawn[activeType]), px(drawn[other]));
  for (const [type, i] of [[activeType, a], [other, b]]) {
    const [lng, lat] = drawn[type].geometry.coordinates[i];
    routeLabels[type].setLatLng([lat, lng]);
  }
}

// Meeting: each label hangs over its own spot. Where the two would overlap,
// only the selected one shows.
function placeSpotLabels(other, zoom) {
  const at = type => _map.project(drawn[type].spot, zoom);
  for (const type of [activeType, other]) routeLabels[type].setLatLng(drawn[type].spot);
  const gap = at(activeType).subtract(at(other));
  const hidden = Math.abs(gap.x) < LABEL_BOX[0] && Math.abs(gap.y) < LABEL_BOX[1];
  routeLabels[other].getElement().style.display = hidden ? 'none' : '';
}

function clearRoutes() {
  [...routeLayers, ...Object.values(routeLabels)].forEach(l => _map.removeLayer(l));
  routeLayers = [];
  routeLabels = {};
}

// Identity is carried by the line style and the labels, not by colour: with
// both routes in the same gradient and the unselected one dimmed, a pale
// yellow stretch all but vanished on the light basemap, and nothing on the
// map said which line was the sunny one.
function drawRoutes() {
  clearRoutes();
  const { sunny, shady } = drawn;
  const select = (type) => () =>
    window.dispatchEvent(new CustomEvent('route-select', { detail: { type } }));

  // The spot follows the selected tab, so it is redrawn with the lines.
  const { spot } = drawn[shady ? activeType : 'sunny'];
  if (spot) routeLayers.push(L.marker([spot.lat, spot.lng], { icon: pinIcon('via'), keyboard: false }).addTo(_map));

  // Night, or ORS had one route: nothing to tell apart.
  if (!shady) {
    routeLayers.push(...drawGradientRoute(sunny.geometry.coordinates, sunny.segShade ?? [], 5.5, select('sunny')));
    return;
  }

  const other = activeType === 'sunny' ? 'shady' : 'sunny';
  const active = drawn[activeType];
  routeLayers.push(drawAltRoute(drawn[other].geometry.coordinates, select(other)));
  routeLayers.push(...drawGradientRoute(active.geometry.coordinates, active.segShade ?? [], 5.5, select(activeType)));
  for (const type of ['sunny', 'shady']) {
    routeLabels[type] = drawRouteLabel(type, drawn[type], type === activeType, select(type));
  }
  placeLabels();
}

// "Center on my location" control, Leaflet-native (stacks under the default
// zoom control, top-left) — deliberately separate from the start/end
// "ma position" input buttons: clicking it doesn't touch any address field,
// it only asks src/app/geo.ts (via the 'locate-me' event, same pattern as
// 'route-select' below) to fetch precise geolocation and show it.
const LocateControl = L.Control.extend({
  options: { position: 'topleft' },
  onAdd() {
    const btn = L.DomUtil.create('button', 'leaflet-bar locate-control');
    btn.type = 'button';
    btn.title = tr('locate_btn_title');
    btn.setAttribute('aria-label', tr('locate_btn_title'));
    btn.innerHTML = targetIcon;
    L.DomEvent.disableClickPropagation(btn);
    L.DomEvent.on(btn, 'click', () => window.dispatchEvent(new CustomEvent('locate-me')));
    return btn;
  },
});

// The "what do I do?" link to the demo. Rendered in the page rather than here,
// so it carries its language and works as a plain link before any script; a
// control only moves it into the bottom-right corner, stacked above the
// attribution. src/app/intro.ts handles the click.
const OnboardingControl = L.Control.extend({
  options: { position: 'bottomright' },
  onAdd() {
    const link = document.getElementById('onboarding-btn');
    L.DomEvent.disableClickPropagation(link);
    return link;
  },
});

// The timezone guess is synchronous, so the first tiles drawn are the ones
// that stay. Applied after the fact, it cost a whole view's tiles.
function firstView() {
  return browserInitialView() ?? { center: [46.5197, 6.6323], zoom: 14 };
}

export function initMap() {
  insertMapCss(leafletCss);
  const { center, zoom } = firstView();
  // Leaflet's own zoom buttons are named in English.
  _map = L.map('map', { zoomControl: false }).setView(center, zoom);
  L.control.zoom({ zoomInTitle: tr('zoom_in'), zoomOutTitle: tr('zoom_out') }).addTo(_map);
  initBasemap();

  new LocateControl().addTo(_map);
  new OnboardingControl().addTo(_map);
  placeCredits();

  _map.on('click', () => collapseDrawer());
  _map.on('click', openPickPopup);
  _map.on('zoomend', placeLabels);

  // The intro bubble, the splash and the sun badge are plain HTML children of
  // #map, so a click on any of them reaches Leaflet's container underneath.
  // That was harmless while a map click only collapsed the drawer; now it
  // would drop a "use this point" menu behind the thing the user was actually
  // clicking. Leaflet's own controls already do this for themselves.
  for (const id of ['app-description', 'map-splash', 'map-sun-info']) {
    const el = document.getElementById(id);
    if (el) L.DomEvent.disableClickPropagation(el);
  }
}

// Under the drawer layout, the results drawer covers the bottom of the map and
// the attribution corner with it. The attribution then moves to a band at the
// bottom of the screen that the drawer docks above, and drops the "Leaflet"
// prefix to fit on one line. Moved rather than copied: the basemap swaps keep
// updating the same element.
function placeCredits() {
  const band = document.getElementById('map-credits');
  if (!band) return;
  const control = _map.attributionControl;
  const corner = _map.getContainer().querySelector('.leaflet-bottom.leaflet-right');
  const prefix = control.options.prefix;
  const sidePanel = matchMedia(SIDE_PANEL_MQ);
  const place = () => {
    control.setPrefix(sidePanel.matches ? prefix : false);
    (sidePanel.matches ? corner : band).append(control.getContainer());
  };
  place();
  sidePanel.addEventListener('change', place);
}

// Brings in the vector basemap, once. Whatever needs MapLibre awaits this.
export function ensureBasemapGl() {
  if (_glReady) return _glReady;
  _glReady = loadMaplibre().then(() => new Promise((resolve) => {
    // No attribution option: maplibre-gl-leaflet ignores it and reads the
    // style's own sources instead, which is what lets it follow a fallback.
    const glLayer = L.maplibreGL({ style: STADIA_STYLE }).addTo(_map);
    _glMap = glLayer.getMaplibreMap();
    const overRaster = _rasterLayer ? _glMap.getContainer() : null;
    if (overRaster) overRaster.style.opacity = '0';
    // Fires after the fallback style too, when Stadia refused the first one.
    _glMap.once('load', () => {
      glLoaded = true;
      fadeInOver(overRaster);
      markBasemapDrawn();
      resolve();
    });
    watchBasemapErrors(glLayer);
  }));
  return _glReady;
}

// Image tiles draw the first view, with no WebGL at all. MapLibre still
// comes, since it carries the footprints outside Switzerland (see
// tileBuildings.js), but only once someone is using the page.
function initBasemap() {
  _rasterLayer = L.tileLayer(RASTER_TILES, {
    attribution: RASTER_ATTRIBUTION,
    maxZoom: 20,
  }).addTo(_map);

  let drew = 0;
  _rasterLayer.on('tileload', () => { drew++; });
  // 'load' fires once the first view has settled, failed tiles included.
  _rasterLayer.once('load', () => {
    if (drew > 0) return markBasemapDrawn();
    // Not one tile drew, so Stadia is refusing us and an <img> error carries
    // no status to say so. There is no raster OpenFreeMap: hand it to the
    // vector map, which can switch styles, and let it lift the splash.
    ensureBasemapGl();
  });

  // A gesture, not a timer: before one, nobody is looking at the map.
  const boot = () => ensureBasemapGl();
  for (const ev of ['pointerdown', 'wheel', 'keydown']) {
    _map.getContainer().addEventListener(ev, boot, { once: true, passive: true });
  }
}

// The two renderings place labels a pixel or two apart and fit a different
// number of them in, so a swap in one frame reads as a jump.
function fadeInOver(gl) {
  if (!gl || matchMedia('(prefers-reduced-motion: reduce)').matches) return dropRaster();
  gl.style.transition = `opacity ${SWAP_FADE_MS}ms ease`;
  requestAnimationFrame(() => { gl.style.opacity = '1'; });
  setTimeout(dropRaster, SWAP_FADE_MS);
}

// Two basemaps means two sets of tiles and two lines of attribution.
function dropRaster() {
  if (!_rasterLayer) return;
  // Leaflet drops the layer's attribution with it.
  _map.removeLayer(_rasterLayer);
  _rasterLayer = null;
}

function markBasemapDrawn() {
  if (basemapLoaded) return;
  basemapLoaded = true;
  // The intro lifts the splash: it waits for the swing to finish too.
  window.dispatchEvent(new Event('basemap-drawn'));
}

// Every basemap error, whichever style it comes from. The first time Stadia
// refuses something (see basemap.js), the map swaps to OpenFreeMap: once per
// page, so OpenFreeMap's own failures never swap anything back.
function watchBasemapErrors(glLayer) {
  let switched = false;
  _glMap.on('error', (e) => {
    // A listener mutes MapLibre's own console report: keep it.
    console.error(e.error);
    // A tile that fails with anything but a 404 doesn't redraw the map. When
    // the last tile of the first view does, 'load' never fires and the splash
    // stays up.
    _glMap.triggerRepaint();
    const refused = !switched && refusal(e.error);
    if (!refused) return;
    switched = true;
    const before = glLayer.getAttribution();
    _glMap.once('style.load', () => tuneFallback(_glMap));
    _glMap.setStyle(FALLBACK_STYLE, { diff: false });
    track('basemap_fallback', refused);
    // Before the first load, maplibre-gl-leaflet sets the attribution on
    // 'load' by itself. After it, nothing does.
    if (glLoaded) {
      _glMap.once('idle', () => {
        _map.attributionControl?.removeAttribution(before).addAttribution(glLayer.getAttribution());
      });
    }
  });
}

// The form's two places are two people's starts, or a stroll has only one
// (fields.ts setMode).
const meetMode = () => document.body.classList.contains('meet');
const loopMode = () => document.body.classList.contains('loop');

const pickLabel = (role) => {
  if (role === 'start') return 'map_pick_start';
  if (role === 'end') return meetMode() ? 'map_pick_end_meet' : 'map_pick_end';
  return drawn?.via || previewMarkers.via ? 'map_pick_via_move' : 'map_pick_via';
};

// Click anywhere on the map to use that spot as an endpoint, so a walk can be
// planned without typing an address at all. A popup with the roles in it
// rather than a mode armed beforehand: the map is a pan/zoom surface, and a
// bare click can't be allowed to move a pin on its own. Leaflet's own popup
// carries the parts that are tedious by hand — anchored to a latlng, so it
// tracks the map while panning, and closed by the next click or Escape.
function openPickPopup(e) {
  const box = L.DomUtil.create('div', 'pick-menu');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', tr('map_pick_label'));

  // A stop needs a trip to be added to.
  const trip = !meetMode() && (drawn || (previewMarkers.start && previewMarkers.end));
  const roles = ['start', ...(loopMode() ? [] : ['end']), ...(trip ? ['via'] : [])];
  for (const role of roles) {
    const btn = L.DomUtil.create('button', 'pick-btn', box);
    btn.type = 'button';
    btn.dataset.role = role;
    btn.textContent = tr(pickLabel(role));
    L.DomEvent.on(btn, 'click', () => {
      _map.closePopup();
      window.dispatchEvent(new CustomEvent('map-point-picked', {
        detail: { role, lat: e.latlng.lat, lng: e.latlng.lng },
      }));
    });
  }
  // Keeps a click inside the menu from reaching the map underneath, which
  // would immediately reopen the popup one pixel further along.
  L.DomEvent.disableClickPropagation(box);

  // With a close button, unlike most popups: dismissing this one by clicking
  // the map is impossible, because that click just opens another menu one
  // spot further along. Escape closes it too, but that is no help on a phone
  // and invisible everywhere else.
  // Leaflet pans the menu into the map's box, which on phones runs under the
  // header and the form: it pans it clear of them too.
  const popup = L.popup({
    className: 'pick-popup',
    closeButton: true,
    offset: [0, 4],
    autoPanPaddingTopLeft: [5, mapInsetTopPx() + 5],
  })
    .setLatLng(e.latlng)
    .setContent(box)
    .openOn(_map);

  // Leaflet's own close button is labelled "Close popup", in English.
  popup.getElement()?.querySelector('.leaflet-popup-close-button')
    ?.setAttribute('aria-label', tr('aria_close'));
}

// Styled in main.css (.map-pin). No size or anchor here: Leaflet writes those
// inline on the element, and the CSS centres the pin on its point itself.
function pinIcon(role) {
  return L.divIcon({ className: `map-pin ${role}`, iconSize: null });
}

export function clearMap() {
  clearRoutes();
  drawn = null;
  markerLayers.forEach(l => _map.removeLayer(l));
  markerLayers = [];
  for (const role of Object.keys(previewMarkers)) {
    if (previewMarkers[role]) { _map.removeLayer(previewMarkers[role]); previewMarkers[role] = null; }
  }
  clearApproxLocation();
}

// pan: fly to the pin, which is what an address or a geolocation fix wants —
// the point is somewhere else. A point picked on the map is already in view
// and under the user's finger, so moving the map there would only take the
// surroundings they aimed at away from them.
export function setPreviewPin(role, coords, { pan = true } = {}) {
  // A real pin supersedes the rough "my location" marker, if one is showing.
  clearApproxLocation();
  if (previewMarkers[role]) _map.removeLayer(previewMarkers[role]);
  previewMarkers[role] = L.marker([coords.lat, coords.lng], { icon: pinIcon(role), keyboard: false }).addTo(_map);
  if (pan) _map.flyTo([coords.lat, coords.lng], Math.max(_map.getZoom(), 16), { duration: 0.6 });
}

// The chrome above the map changed height (see initLayout), which Leaflet,
// watching only the window, would miss. `prevTop` is where the map's top edge
// was: the view shifts by as much, so what was on screen stays put.
export function mapTopMoved(prevTop) {
  const dy = _map.getContainer().getBoundingClientRect().top - prevTop;
  // A zoom animation sets its target view again as it ends, in the new size,
  // which would undo the shift: it waits for zoomend. Measured now, so two
  // moves during one animation add up. Leaflet has no public flag for this.
  if (_map._animatingZoom) {
    _map.once('zoomend', () => shiftView(dy));
    return;
  }
  shiftView(dy);
}

function shiftView(dy) {
  _map.invalidateSize({ pan: false });
  if (dy) _map.panBy([0, dy], { animate: false });
}

// Recenters only — no marker. Used for the passive, permission-free initial
// view (timezone guess, or a silently-already-granted precise position —
// see review 3.2/4.1): neither is the result of an explicit action in this
// session, so neither gets the "my location" dot (that's reserved for
// showMyLocation below, kept deliberately separate).
export function centerMap(lat, lng, zoom) {
  _map.setView([lat, lng], zoom);
}

// Recenters AND drops a translucent "my location" dot (deliberately not a
// solid pin like start/end) — used only as the direct result of an explicit
// geolocation action: the locate-me control above, or (in future) an
// already-known position surfaced from a user gesture.
export function showMyLocation(lat, lng, title) {
  clearApproxLocation();
  hereMarker = L.circleMarker([lat, lng], {
    radius: 8,
    color: '#3b82f6',
    weight: 2,
    fillColor: '#3b82f6',
    fillOpacity: 0.35,
  }).addTo(_map);
  if (title) hereMarker.bindTooltip(title, { direction: 'top' });
  _map.setView([lat, lng], 15);
}

export function clearApproxLocation() {
  if (hereMarker) { _map.removeLayer(hereMarker); hereMarker = null; }
}

// Removes a preview pin without adding a replacement (e.g. clearing an address field).
export function clearPreviewPin(role) {
  if (previewMarkers[role]) { _map.removeLayer(previewMarkers[role]); previewMarkers[role] = null; }
}

// Swap start/end preview pins: positions are unchanged, only the colors and
// role references switch. Tolerates either pin being absent.
export function swapPreviewPins() {
  const start = previewMarkers.start;
  const end   = previewMarkers.end;
  if (start) start.setIcon(pinIcon('end'));
  if (end)   end.setIcon(pinIcon('start'));
  previewMarkers.start = end;
  previewMarkers.end   = start;
}

// type: 'sunny' | 'shady'. A no-op for the route already selected, which is what the callers that
// re-assert the selection after a render (scrubber ticks) pass.
export function setActiveRoute(type) {
  if (type === activeType) return;
  activeType = type;
  if (drawn) drawRoutes();
}

// fit: frame the two ends. Only a search's first render asks for it: a
// scrubber tick or the vegetation pass redraws the same routes, and refitting
// then undid whatever zoom or pan the user had made to look at a street.
export function displayRoutes(startC, endC, sunny, shady, { fit = true, via = /** @type {{ lat: number, lng: number } | null} */ (null) } = {}) {
  // Two people meeting: each route comes with its own spot.
  const meet = !!sunny.spot;
  clearMap();
  drawn = { sunny, shady, via };
  drawRoutes();

  markerLayers.push(L.marker([startC.lat, startC.lng], { icon: pinIcon('start'), keyboard: false }).addTo(_map));
  // A loop ends on its start pin, and only its line says how far it goes.
  const loop = startC.lat === endC.lat && startC.lng === endC.lng;
  if (!loop) markerLayers.push(L.marker([endC.lat, endC.lng], { icon: pinIcon('end'), keyboard: false }).addTo(_map));

  if (via) markerLayers.push(L.marker([via.lat, via.lng], { icon: pinIcon('via'), keyboard: false }).addTo(_map));

  if (fit) {
    // Nor do the two ends say how far a stop takes the walk.
    fitWithChrome(loop || via || meet
      ? L.latLngBounds([sunny, shady].flatMap(rt => (rt ? rt.geometry.coordinates.map(([lng, lat]) => [lat, lng]) : [])))
      : L.latLngBounds([startC.lat, startC.lng], [endC.lat, endC.lng]));
  }
  // The fit may not fire a zoomend (same zoom as before), and the labels were
  // placed at the zoom before it.
  placeLabels();
}

// Fits `bounds` into the strip of map the user can actually see.
//
// Padding measured rather than assumed, so the route doesn't land under the
// chrome. Which edge that is depends on the layout: the drawer and scrubber
// cover the bottom on mobile, the docked panel covers the left on desktop.
// Then clamped to whatever the container measures, and the zoom capped:
// asking for more padding than the map is tall (a small phone in portrait
// with the soft keyboard open measures ~204px here) makes Leaflet store an
// Infinity zoom without complaining, and the map then dies with "Invalid
// LatLng object: (NaN, NaN)" at the next resize. See mapFit.js.
function fitWithChrome(bounds, options = {}) {
  // The size Leaflet holds can predate a change made earlier in this task.
  syncMapTop();
  const padding = {
    topLeft: [
      FIT_PADDING.topLeft[0] + leftOverlayPx(),
      // The demo keeps its bubble over the results: fit below it when it
      // reaches lower than the sun badge the default already clears. On
      // phones the badge sits under the chrome floating over the map.
      Math.max(FIT_PADDING.topLeft[1] + mapInsetTopPx(), topOverlayPx() + FIT_TOP_GAP),
    ],
    bottomRight: [FIT_PADDING.bottomRight[0], bottomOverlayPx()],
  };
  _map.fitBounds(bounds, {
    ...clampFitPadding(_map.getSize(), padding),
    maxZoom: FIT_MAX_ZOOM,
    ...options,
  });
}

// --- Vector-tile building source --------------------------------------------
// The three map-side primitives tileBuildings.js needs, kept here so that
// module stays free of Leaflet/MapLibre and testable under vitest.

// The zoom fitToBbox() below would land on, without moving anything — so a
// route too long to fit at building-tile zoom can be handed to Overpass
// before the map has been dragged across Europe for nothing.
//
// Returned in MapLibre's units, like glZoom(), since MapLibre's zoom is what
// picks the tile the buildings come from. It runs one step below Leaflet's
// for the same scale (512px vector tiles against Leaflet's 256px grid); the
// offset is measured off the live map rather than hardcoded, so it holds
// whatever maplibre-gl-leaflet does internally.
export function bboxZoom(bbox, { chrome = true } = {}) {
  const [s, w, n, e] = bbox;
  const padding = chrome ? chromePaddingPoint() : L.point(0, 0);
  const fit = Math.min(_map.getBoundsZoom(L.latLngBounds([s, w], [n, e]), false, padding), FIT_MAX_ZOOM);
  return fit + glZoomOffset();
}

function chromePaddingPoint() {
  const { paddingTopLeft, paddingBottomRight } = clampFitPadding(_map.getSize(), {
    topLeft: [FIT_PADDING.topLeft[0] + leftOverlayPx(), FIT_PADDING.topLeft[1]],
    bottomRight: [FIT_PADDING.bottomRight[0], bottomOverlayPx()],
  });
  return L.point(paddingTopLeft).add(L.point(paddingBottomRight));
}

// [s, w, n, e] — same shape as routesBbox(). Moves the map there without an
// animation (the route is drawn right after anyway) and resolves once MapLibre
// has finished loading the tiles for the new view, since querySourceFeatures
// only ever sees tiles that are already in memory.
// `chrome: false` fits the bbox edge to edge, ignoring the padding that keeps
// a route clear of the drawer. Only for this pass: nothing is drawn yet, and
// displayRoutes re-fits with the real padding a moment later — but the padding
// costs close to a zoom level on a phone, which is the difference between
// reading the buildings from the tiles and waiting on Overpass.
export function fitToBbox(bbox, { timeoutMs = 6000, chrome = true } = {}) {
  const [s, w, n, e] = bbox;
  const bounds = L.latLngBounds([s, w], [n, e]);
  if (chrome) fitWithChrome(bounds, { animate: false });
  else _map.fitBounds(bounds, { maxZoom: FIT_MAX_ZOOM, animate: false });
  return whenIdle(timeoutMs);
}

// Centres the map on a point at exactly `glTarget` in MapLibre's units,
// whatever Leaflet's own scale is. fitToBbox() lets the box decide the zoom,
// which on a phone means the box fills the screen and the view holds nothing
// else; this holds the zoom at the level building tiles exist at and covers
// as much ground around it as the screen allows. Rounded up, never down: a
// fractional offset must not land the gl layer below the level asked for.
export function viewAt([lat, lng], glTarget, { timeoutMs = 6000 } = {}) {
  _map.setView([lat, lng], Math.ceil(glTarget - glZoomOffset()), { animate: false });
  return whenIdle(timeoutMs);
}

function glZoomOffset() {
  return _glMap ? _glMap.getZoom() - _map.getZoom() : 0;
}

// 'idle' rather than areTilesLoaded(): the layer has just been told to move,
// so the tiles for the *previous* view can still read as loaded for a frame.
// The timeout is the floor under a tile server that never answers — the caller
// falls back to Overpass on an empty result.
function whenIdle(timeoutMs) {
  return new Promise((resolve) => {
    if (!_glMap) return resolve();
    const done = () => { clearTimeout(timer); _glMap.off('idle', done); resolve(); };
    const timer = setTimeout(done, timeoutMs);
    _glMap.on('idle', done);
  });
}

export function glZoom() {
  return _glMap ? _glMap.getZoom() : 0;
}

// Where the user is currently looking. Used as the geographic anchor for a
// search: both the autocomplete and the typed path bias their lookup towards
// it rather than resolving a bare name against the whole planet.
export function mapCenter() {
  if (!_map) return null;
  const { lat, lng } = _map.getCenter();
  return { lat, lng };
}

// What the map is actually showing, [s, w, n, e] like the rest of this file.
// A pan fits one cell but fills a whole viewport, so tileBuildings.js reads
// every other cell this already covers rather than panning to it too.
// Deliberately conservative: the tiles queryBuildingFeatures() returns always
// reach past these bounds, never stop short of them.
export function viewportBbox() {
  if (!_map) return null;
  const b = _map.getBounds();
  return [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
}

// Every building feature in the currently loaded tiles, geometry already in
// lng/lat. Not filtered to the viewport: querySourceFeatures returns whole
// tiles, which is exactly what we want (the route bbox is the filter, and it
// is applied in tileBuildings.js).
export function queryBuildingFeatures() {
  if (!_glMap) return [];
  try {
    return _glMap.querySourceFeatures('openmaptiles', { sourceLayer: 'building' });
  } catch (err) {
    console.warn('querySourceFeatures(building) failed', err);
    return [];
  }
}
