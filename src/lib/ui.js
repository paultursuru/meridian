import { fmtDist, fmtDur, fmtHm, deltaPhrases } from './helpers.js';
import { routesAlike } from './shadow.js';
import { tr } from './i18n.js';
import { track } from './analytics.js';
import { getLang } from './i18n.js';
import { ribbonGradient } from './sunRibbon.js';

// The status strings open on an emoji, which a screen reader reads by name.
const LEAD_EMOJI = /^(\p{Extended_Pictographic}\uFE0F?)\s*/u;

export function setStatus(msg) {
  const el = document.getElementById('status');
  const m = msg ? LEAD_EMOJI.exec(msg) : null;
  if (m) {
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = `${m[1]} `;
    el.replaceChildren(icon, msg.slice(m[0].length));
  } else {
    el.textContent = msg || '';
  }
  el.classList.toggle('on', !!msg);
}

// For screen readers only, in the same live region: the result it describes
// is already on screen.
export function announce(msg) {
  const el = document.getElementById('status');
  el.textContent = msg.replace(LEAD_EMOJI, '');
  el.classList.remove('on');
}

let toastTimer = null;

// Transient, non-blocking notification (replaces alert()). Auto-dismisses.
// type: 'error' (default) — styled via .toast-<type> in main.css.
export function showToast(msg, type = 'error') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'alert');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = `toast toast-${type} on`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 4500);
}

// OSM building-height confidence hint (review 3.5), and — since review #2
// §1.1 — the data-failure warning: honest disclosure of how much of the
// shade computation rests on real data vs. type/default guesses (or nothing
// at all), so sparse-coverage or failed-fetch searches read as "data gap"
// rather than "broken app". msg falsy (e.g. night search) hides the note.
// level: 'info' (default, today's neutral coverage/empty/partial notes) or
// 'warn' (a fetch outright failed — invalidates the ratio above it).
// note: heightNote()'s result, or null. A plain text shows as is; a summary
// folds its details into a <details>, which stays open across a re-render
// (the vegetation pass re-renders the note once it lands).
export function showQualityNote(note) {
  const el = document.getElementById('quality-note');
  const wasOpen = el.querySelector('details')?.open ?? false;
  el.replaceChildren();
  el.classList.toggle('on', !!note);
  el.classList.toggle('warn', !!note && note.level === 'warn');
  if (!note) return;
  if (note.text) { el.textContent = note.text; return; }
  const details = document.createElement('details');
  details.open = wasOpen;
  const summary = document.createElement('summary');
  summary.textContent = note.summary;
  const body = document.createElement('div');
  body.textContent = note.details.join('\n');
  details.append(summary, body);
  el.append(details);
  if (note.notice) {
    const notice = document.createElement('p');
    notice.textContent = note.notice;
    el.append(notice);
  }
}

// Desktop side panel (main.css): the results dock to the left of the map
// instead of sliding up from the bottom, both routes on screen at once.
// Read on demand rather than cached — the breakpoint can be crossed by a window
// resize at any time.
export const SIDE_PANEL_MQ = '(min-width: 900px)';
function sidePanel() {
  return window.matchMedia?.(SIDE_PANEL_MQ).matches ?? false;
}

export function initTabs(onTabChange) {
  // Bound once for every control that names a route: the tab buttons on
  // mobile, and the card titles that replace them in the side panel.
  const select = (type) => {
    if (!type || document.getElementById('tab-btn-' + type)?.classList.contains('active')) return;
    setActiveTab(type);
    onTabChange?.(type);
  };

  document.querySelectorAll('[data-tab]').forEach(el => {
    el.addEventListener('click', () => select(el.dataset.tab));
  });

  // In the side panel the whole card is the target, not just its title — the
  // tabs are gone and the cards are what the user is looking at. The "already
  // active" guard above is what keeps this quiet on mobile, where the single
  // visible pane is by definition the active one.
  document.querySelectorAll('.tab-pane').forEach(pane => {
    pane.addEventListener('click', () => select(pane.id.replace('tab-', '')));
  });
}

let syncLayout = () => {};
let mapInsetTop = 0;

// The map's top edge moves with whatever sits above it: the install banner,
// the search form folding onto its line, that line wrapping. It keeps
// --map-top honest for the side panel, which docks there, and calls
// onTopMoved(prevTop) for Leaflet, which only watches the window.
//
// On phones the map runs under the header and the search panel instead, which
// float over it (main.css): its edge stays at the top of the screen, and what
// moves is the panel's bottom edge. --map-top is the top of the part of the
// map left in view either way, and --map-inset-top how far that is below the
// map's own edge, for what sits inside the map: its controls, the sun badge.
export function initLayout(onTopMoved) {
  const map = document.getElementById('map');
  if (!map) return;
  const panel = document.getElementById('search-panel');
  // getBoundingClientRect, not offsetTop: the chrome above the map does not
  // land on whole pixels (the search panel's 1px border, a wrapped row), and
  // offsetTop rounds — which left a hairline of map showing above the panel.
  // The panel is position: fixed and the page never scrolls, so the viewport
  // coordinate is the right one to hand it.
  let top = map.getBoundingClientRect().top;
  syncLayout = () => {
    const prevTop = top;
    top = map.getBoundingClientRect().top;
    const inView = Math.max(top, panel?.getBoundingClientRect().bottom ?? top);
    mapInsetTop = inView - top;
    document.documentElement.style.setProperty('--map-top', `${inView}px`);
    document.documentElement.style.setProperty('--map-inset-top', `${mapInsetTop}px`);
    if (top !== prevTop) onTopMoved(prevTop);
  };
  syncLayout();
  // #map, the flex:1 item of the column, resizes with the chrome above it. On
  // phones it doesn't, so the floating chrome is watched too.
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(syncLayout);
    for (const id of ['map', 'header', 'install-banner', 'search-panel']) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
  }
  window.addEventListener('resize', syncLayout);

  // The credits band under the drawer layout: the drawer's peek and the map's
  // bottom controls sit on its height (--credits-h in main.css). It can wrap
  // or vanish when the window crosses the side panel's breakpoint. Rounded up:
  // the © falls back to a font with a taller line, a fraction of a pixel.
  const credits = document.getElementById('map-credits');
  if (credits && typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--credits-h', `${Math.ceil(credits.getBoundingClientRect().height)}px`);
      updateScrubberPosition();
    }).observe(credits);
  }
}

// The observer reports at the end of the frame. A fit in the same task as the
// change would frame the route in the map's old box: it calls this first.
export function syncMapTop() {
  syncLayout();
}

// How far down into the map the chrome floating over it reaches (see
// initLayout): the header and the search panel on phones, 0 elsewhere.
export function mapInsetTopPx() {
  return mapInsetTop;
}

export function setActiveTab(type) {
  document.querySelectorAll('.tab-btn').forEach(b => {
    const active = b.dataset.tab === type;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('.tab-pane').forEach(p =>
    p.classList.toggle('active', p.id === 'tab-' + type)
  );
  // The side panel's card titles stand in for the hidden tabs there.
  document.querySelectorAll('.pane-title').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.tab === type))
  );
}

export function renderTab(id, rt) {
  const prefix = id.replace('tab-', '');
  const g = (suffix) => document.getElementById(`${prefix}-${suffix}`);

  const lang = getLang();
  const sunPct   = Math.round(rt.sunScore * 100);
  const shadePct = 100 - sunPct;
  const shadedM  = Math.round((1 - rt.sunScore) * rt.distance);
  const sunnyM   = Math.round(rt.sunScore * rt.distance);

  g('shade-pct').textContent   = shadePct + '\u00a0%';
  g('sun-pct').textContent     = sunPct + '\u00a0%';
  g('shade-fill').style.width  = shadePct + '%';
  g('sun-fill').style.width    = sunPct + '%';
  g('dist').textContent        = fmtDist(rt.distance, lang);
  g('dur').textContent         = fmtDur(rt.duration);
  g('shaded-dist').textContent = fmtDist(shadedM, lang);
  g('sun-dist').textContent    = fmtDist(sunnyM, lang);

  const elevEl   = g('elev');
  const elevStat = g('elev-stat');
  elevStat.style.display = '';
  if (rt.elevation) {
    elevEl.textContent = `↑\u00a0${rt.elevation.up}\u00a0m ↓\u00a0${rt.elevation.down}\u00a0m`;
    elevEl.classList.remove('elev-loading');
  } else {
    elevEl.textContent = '…';
    elevEl.classList.add('elev-loading');
  }
}

// State the trade-off instead of making the user switch tabs and do the
// subtraction themselves: each tab says what choosing it costs or saves in
// time against the minutes of sun it adds (sunny tab) or avoids (shady tab).
function renderDeltas(sunny, shady) {
  const phrases = deltaPhrases(sunny, shady, tr);
  document.getElementById('sunny-delta').textContent = phrases.sunny;
  document.getElementById('shady-delta').textContent = phrases.shady;
}

// Folded state of the desktop side panel. One piece of state, written to two
// elements: the scrubber is docked to the panel's bottom edge but lives outside
// it in the DOM (on mobile it has to float above the sheet, not inside it), so
// no selector reaches it from #results.
function setPanelCollapsed(collapsed) {
  document.getElementById('results')?.classList.toggle('collapsed', collapsed);
  document.getElementById('time-scrubber')?.classList.toggle('panel-collapsed', collapsed);
  document.getElementById('panel-toggle')?.setAttribute('aria-expanded', String(!collapsed));
}

let drawerInited = false;

// Past this many px a press on the drawer is a drag, not a tap.
const DRAG_SLOP = 6;
// The release speed is read over the drag's last 100 ms, and the sheet coasts
// at that speed for 200 ms to pick the state it settles on.
const VELOCITY_WINDOW_MS = 100;
const FLING_MS = 200;

function initDrawer() {
  if (drawerInited) return;
  drawerInited = true;

  const drawer = document.getElementById('results');
  const handle = document.getElementById('drawer-handle');

  // The side panel has no collapsed state, so the handle is inert there (CSS
  // drops its pointer events and its grab bar). Take it out of the tab order
  // too, rather than leaving a focusable control that does nothing.
  const syncHandle = () => {
    const inert = sidePanel();
    handle.tabIndex = inert ? -1 : 0;
    handle.setAttribute('aria-hidden', String(inert));
  };
  syncHandle();
  window.matchMedia?.(SIDE_PANEL_MQ).addEventListener('change', syncHandle);

  // What the handle does on mobile — get the results out of the way of the
  // map — the panel gets from its own edge button.
  const toggle = document.getElementById('panel-toggle');
  toggle?.addEventListener('click', () =>
    setPanelCollapsed(!drawer.classList.contains('collapsed')));

  // The sheet follows the finger, then settles on the nearer state. Everything
  // above the routes (handle, notes, tabs, Share) drags it, and folded, so does
  // the rest. Expanded, the routes scroll: a pull down only moves the sheet when
  // they are already at the top. A gesture becomes a drag past DRAG_SLOP, so
  // buttons keep their tap. Only a tap on the handle toggles.
  const body = document.getElementById('drawer-body');
  const scrubber = document.getElementById('time-scrubber');
  let g = null;

  // pull: which way a vertical move belongs to the sheet rather than to the
  // routes' own scroll ('any', 'down' or 'none').
  function gestureStart(x, y, target) {
    g = null;
    if (sidePanel() || !drawer.classList.contains('on')) return;
    const scrolls = drawer.classList.contains('expanded') || drawer.classList.contains('night');
    const pull = !body.contains(target) || !scrolls ? 'any'
      : body.scrollTop <= 0 ? 'down' : 'none';
    g = { x0: x, y0: y, pull, onHandle: handle.contains(target), dragging: false, y, samples: [] };
  }

  // Returns true once the sheet owns the gesture, so touch can stop the scroll.
  function gestureMove(x, y, time) {
    if (!g) return false;
    const dx = x - g.x0, dy = y - g.y0;
    if (!g.dragging) {
      if (Math.abs(dx) <= DRAG_SLOP && Math.abs(dy) <= DRAG_SLOP) return false;
      const takes = g.pull === 'any' || (g.pull === 'down' && dy > 0);
      if (Math.abs(dx) > Math.abs(dy) || !takes) { g = null; return false; }
      startFollow(y);
    }
    g.y = y;
    g.samples.push([time, y]);
    while (g.samples.length > 2 && time - g.samples[0][0] > VELOCITY_WINDOW_MS) g.samples.shift();
    if (g.follow) moveSheet(g.t0 + (y - g.yFollow));
    return true;
  }

  function startFollow(y) {
    g.dragging = true;
    g.yFollow = y;
    // At night the sheet is shown whole in both states: nothing to follow.
    g.follow = !drawer.classList.contains('night');
    if (!g.follow) return;
    const before = drawer.offsetHeight;
    const shown = new DOMMatrixReadOnly(getComputedStyle(drawer).transform).m42;
    drawer.classList.remove('settling');
    drawer.classList.add('dragging');
    // The route details now take their place, which can make the sheet taller.
    // Keep its top edge where the finger found it.
    g.h = drawer.offsetHeight;
    g.travel = Math.max(0, g.h - drawerPeekPx(drawer));
    g.t0 = shown + (g.h - before);
    moveSheet(g.t0);
  }

  // t: how far the sheet is pushed down, 0 = expanded, g.travel = folded.
  function moveSheet(t) {
    g.t = Math.min(g.travel, Math.max(0, t));
    drawer.style.transform = `translateY(${g.t}px)`;
    if (scrubber.classList.contains('on')) scrubber.style.bottom = `${g.h - g.t + SCRUBBER_GAP}px`;
  }

  function gestureEnd(tap) {
    if (!g) return;
    const ended = g;
    g = null;
    if (!ended.dragging) {
      if (tap && ended.onHandle) toggleDrawer('tap');
      return;
    }
    swallowNextClick();
    if (!ended.follow) {
      const dy = ended.y0 - ended.y;
      if (dy > 40) expandDrawer('drag');
      else if (dy < -40) collapseDrawer();
      return;
    }
    // Where the sheet would coast to: a flick opens or closes it from anywhere.
    const [first, last] = [ended.samples[0], ended.samples[ended.samples.length - 1]];
    const speed = last[0] > first[0] ? (last[1] - first[1]) / (last[0] - first[0]) : 0;
    const open = ended.t + speed * FLING_MS < ended.travel / 2;
    drawer.style.transform = '';
    // Folding, the details stay laid out until the slide ends (transitionend).
    // The inline px give way to a percentage, so a slide starts even from the
    // folded position itself.
    if (!open) drawer.classList.add('settling');
    drawer.classList.remove('dragging');
    if (open) expandDrawer('drag');
    else collapseDrawer();
    updateScrubberPosition();
  }

  // A mouse drag that starts and ends on a tab would also click it.
  function swallowNextClick() {
    const swallow = e => { e.stopPropagation(); e.preventDefault(); };
    drawer.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => drawer.removeEventListener('click', swallow, { capture: true }), 0);
  }

  drawer.addEventListener('transitionend', e => {
    if (e.target === drawer && e.propertyName === 'transform') drawer.classList.remove('settling');
  });

  let lastTouch = -Infinity;
  // A second finger is a pinch, not a drag: let it go.
  drawer.addEventListener('touchstart', e => {
    lastTouch = e.timeStamp;
    if (e.touches.length === 1) gestureStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
    else gestureEnd(false);
  }, { passive: true });
  drawer.addEventListener('touchmove', e => {
    if (e.touches.length !== 1) return gestureEnd(false);
    const p = e.touches[0];
    if (gestureMove(p.clientX, p.clientY, e.timeStamp) && e.cancelable) e.preventDefault();
  }, { passive: false });
  drawer.addEventListener('touchend', e => { lastTouch = e.timeStamp; gestureEnd(true); });
  drawer.addEventListener('touchcancel', () => gestureEnd(false));

  // The mouse drags the part above the routes only: below, it selects text.
  // A tap fires mouse events of its own afterwards, ignored here.
  drawer.addEventListener('mousedown', e => {
    if (e.button !== 0 || body.contains(e.target) || e.timeStamp - lastTouch < 800) return;
    if (!e.target.closest('button')) e.preventDefault();
    gestureStart(e.clientX, e.clientY, e.target);
  });
  document.addEventListener('mousemove', e => gestureMove(e.clientX, e.clientY, e.timeStamp));
  document.addEventListener('mouseup', () => gestureEnd(true));

  handle.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleDrawer('key');
    }
  });

  // Tab into the folded sheet's routes can land below the screen: open it.
  // Not a drawer_open, which counts what people choose to do.
  drawer.addEventListener('focusin', e => {
    if (sidePanel() || drawer.classList.contains('expanded')) return;
    if (!e.target.closest('#drawer-body')) return;
    if (e.target.getBoundingClientRect().bottom <= window.innerHeight) return;
    expandDrawer();
    e.target.scrollIntoView({ block: 'nearest' });
  });
}

// The drawer's full-height state as one open and one close, shared by every
// path that flips it (handle tap, drag, keyboard, the map-click collapse in
// map.js). Deliberately not a history entry: the sheet already has its own
// vertical gesture, and Back undoes the search instead (see src/app/navigation.ts).
// via: 'tap' | 'drag' | 'key', reported as drawer_open. The collapsed drawer
// already shows the ratio, so someone who never manages to open it looks
// satisfied in every other number.
export function expandDrawer(via) {
  const drawer = document.getElementById('results');
  if (!drawer || drawer.classList.contains('expanded')) return;
  drawer.classList.add('expanded');
  updateScrubberPosition();
  if (via) track('drawer_open', { via });
}

export function collapseDrawer() {
  const drawer = document.getElementById('results');
  if (!drawer || !drawer.classList.contains('expanded')) return;
  drawer.classList.remove('expanded');
  // Folded, it shows the top of the route again, not wherever it was scrolled.
  const body = document.getElementById('drawer-body');
  if (body) body.scrollTop = 0;
  updateScrubberPosition();
}

function toggleDrawer(via) {
  if (document.getElementById('results')?.classList.contains('expanded')) collapseDrawer();
  else expandDrawer(via);
}

// single = only one unique route survived dedup: hide the sunny/shady tabs
// (they would show the same route twice), show an honest note instead, and
// render the route's stats — sun/shade split included — in the sunny pane.
// night = before sunrise or after sunset (sun.js#isNight): also single (shortest route), but with a
// night note and without the meaningless sun/shade ratio rows (via CSS on
// the .night class).
// heightFailed = the buildings fetch threw (review #2 §1.1): dims the ratio
// bar via CSS on the .data-failed class, next to the warning quality-note —
// a greyed-out number reads as "don't trust this" faster than any sentence.
export function showResults(sunny, shady, single = false, night = false, heightFailed = false) {
  document.getElementById('tabs').style.display = single ? 'none' : '';
  document.getElementById('single-route-note').classList.toggle('on', single && !night);
  document.getElementById('similar-routes-note')
    .classList.toggle('on', !single && routesAlike(sunny.sunScore, shady.sunScore));
  document.getElementById('night-note').classList.toggle('on', night);
  renderTab('tab-sunny', sunny);
  if (!single) renderTab('tab-shady', shady);
  document.getElementById('sunny-delta').textContent = '';
  document.getElementById('shady-delta').textContent = '';
  if (!single) renderDeltas(sunny, shady);
  const drawer = document.getElementById('results');
  drawer.classList.toggle('night', night);
  drawer.classList.toggle('data-failed', heightFailed);
  // Hiding the tabs is enough on mobile, where only the active pane shows
  // anyway; the side panel shows every pane, so it needs to know that the
  // shady one holds nothing (renderTab was skipped for it above).
  drawer.classList.toggle('single', single);
  // A new search is a request to see its result, so it always arrives with the
  // panel open — same as the sheet, which comes back up on every search.
  setPanelCollapsed(false);
  drawer.classList.add('on');
  initDrawer();
}

// Takes the drawer off screen, collapsed, for a search that was undone. The
// notes inside it go with it; showResults re-sets every class on the next one.
export function hideResults() {
  const drawer = document.getElementById('results');
  drawer.classList.remove('on', 'expanded');
}

// ── Time scrubber ──
// A floating bar docked just above the results drawer (never inside it, so
// it stays put even though the drawer's own content scrolls when expanded).
// It has no notion of routes/sun/shade itself — src/app/searchSession.ts supplies the
// bounds and re-scoring callback; this module only owns its DOM/positioning.
const SCRUBBER_GAP = 8; // px between the drawer's visible top edge and the scrubber

function drawerPeekPx(drawer) {
  return parseFloat(getComputedStyle(drawer).getPropertyValue('--drawer-peek')) || 168;
}

// The scrubber's own height. Hardcoded rather than measured because the one
// caller that needs it (bottomOverlayPx, for map.js) runs on the first render,
// before showScrubber has taken it out of display:none — offsetHeight is 0
// there. Kept in sync with #time-scrubber's padding + content in main.css.
const SCRUBBER_HEIGHT = 34;

// Side-panel layout only: breathing room under the fitted route, and the
// panel width to fall back on if the CSS variable can't be read.
// Kept in sync with --side-panel-w in main.css.
const SIDE_PANEL_MAP_PAD = 40;
// The badges over the mobile scrubber (hourBadges.ts): 40 px and their gap.
// Kept clear even before the forecast lands and shows one, so the route is
// framed once.
const HOUR_BADGES_ROW = 48;
const SIDE_PANEL_FALLBACK_W = 380;

// How much of the map's bottom edge is covered by chrome: the drawer's peek
// plus the scrubber floating above it. map.js keeps the fitted route clear of
// this strip (see mapFit.js), and reading it from the same CSS var the
// scrubber positions itself from means a media query that shrinks the drawer
// re-frames the route to match, with no second copy of the number to update.
export function bottomOverlayPx() {
  // Side panel: nothing covers the bottom of the map any more (the scrubber
  // docks inside the panel), so this is plain breathing room.
  if (sidePanel()) return SIDE_PANEL_MAP_PAD;
  const drawer = document.getElementById('results');
  return (drawer ? drawerPeekPx(drawer) : 168) + SCRUBBER_GAP + SCRUBBER_HEIGHT + HOUR_BADGES_ROW;
}

// How far down into the map the stack under the depart button reaches: the
// demo's note, over the demo's results. Every search closes the date popover
// first, so outside the demo this is 0 for their fits.
export function topOverlayPx() {
  const stack = document.getElementById('depart-overlays');
  const map = document.getElementById('map');
  if (!stack || !map) return 0;
  const box = stack.getBoundingClientRect();
  if (!box.height) return 0;
  return Math.max(0, box.bottom - map.getBoundingClientRect().top);
}

// Map pixels covered on the left, i.e. the side panel's width or nothing.
// Read from the CSS variable rather than measured: displayRoutes fits the
// route before showResults slides the panel in, so at that moment the element
// is still off-screen and its own box would be the wrong thing to trust.
export function leftOverlayPx() {
  if (!sidePanel()) return 0;
  // Folded away: the map has the whole window back, so the next fit should use
  // it (renderAt re-fits on every scrub tick, so this catches up on its own).
  if (document.getElementById('results')?.classList.contains('collapsed')) return 0;
  const w = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--side-panel-w'));
  return w || SIDE_PANEL_FALLBACK_W;
}

// Keeps the scrubber docked to the drawer's actual visible top edge. The
// collapsed height is the fixed CSS peek; the expanded height is content-driven
// (offsetHeight), which the transform-based expand/collapse doesn't change.
//
// Because the expanded case reads offsetHeight, anything that changes the
// drawer's *content* moves its top edge and must re-run this. Firing it only
// on expand/collapse and window resize was not enough: a note appearing while
// the drawer was already open grew it under a scrubber that stayed put, and
// the drawer covered it (reported 2026-08-06 with the grazing-sun note, but
// the vegetation-failed line and the weather note can do the same thing when
// their background fetches resolve). A ResizeObserver on the drawer catches
// every one of those without each caller having to remember.
function updateScrubberPosition() {
  const scrubber = document.getElementById('time-scrubber');
  // Side panel: the scrubber is docked at the panel's bottom edge by CSS, and
  // an inline `bottom` left over from a narrower window would override it.
  if (sidePanel()) {
    scrubber.style.bottom = '';
    return;
  }
  if (!scrubber.classList.contains('on')) return;
  const drawer = document.getElementById('results');
  // Mid-drag, the gesture places it (initDrawer).
  if (drawer.classList.contains('dragging')) return;
  const visibleH = drawer.classList.contains('expanded') ? drawer.offsetHeight : drawerPeekPx(drawer);
  scrubber.style.bottom = `${visibleH + SCRUBBER_GAP}px`;
}

let scrubberInited = false;
let scrubOnChange = () => {};
// Minute the eclipse marker currently points at, or null when it's hidden —
// read by the click handler below, which is bound once and outlives any one
// search's bounds.
let scrubMarkMinutes = null;
let markTravelRaf = 0;

// How long the thumb takes to travel to the eclipse marker when it's clicked.
// Roughly the spin's own duration, so the two read as one gesture.
const MARK_TRAVEL_MS = 600;
// How often the routes/map/URL are actually recomputed while it travels. A
// full render is too heavy to run per frame: measured over the 600 ms travel,
// one render per frame yields 22 distinct thumb positions against 32 with none
// at all. So the thumb and the clock move every frame (cheap: an attribute and
// a string) and the expensive part runs on this slower beat, plus a final one
// on arrival that always lands exactly on the target. 150 ms keeps 25 of those
// 32 positions while still sweeping the shadows three or four times on the way,
// which is what makes the map look like it's following rather than catching up
// at the end.
const MARK_TRAVEL_RENDER_MS = 150;

// The range doesn't fire `input` when its value is set programmatically, so
// the callback is invoked by hand — the same path a drag tick takes, so the
// drawer, map and share URL update exactly as if the user had dragged there.
// 'mark' tells the caller this move came from the marker rather than a drag:
// the two are counted separately, and one click produces several of these.
function renderScrubberAt(range, minutes) {
  range.value = String(minutes);
  scrubOnChange(Number(range.value), 'mark');
}

// Slides rather than jumps: the thumb crossing the afternoon is what makes it
// obvious *that* the time changed and by how much, which a teleport hides.
// Eased out, so it settles on the marker rather than slamming into it.
function travelScrubberTo(range, target) {
  cancelAnimationFrame(markTravelRaf);
  const from = Number(range.value);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (from === target || reduced) {
    renderScrubberAt(range, target);
    return;
  }
  const t0 = performance.now();
  let lastRender = t0;
  const frame = (now) => {
    const p = Math.min(1, (now - t0) / MARK_TRAVEL_MS);
    const eased = 1 - Math.pow(1 - p, 3);
    // Rounded: the range's step is 1 minute, so fractional values would be
    // snapped by the input anyway and the label would jitter between them.
    const minutes = p === 1 ? target : Math.round(from + (target - from) * eased);
    if (p === 1 || now - lastRender >= MARK_TRAVEL_RENDER_MS) {
      lastRender = now;
      renderScrubberAt(range, minutes);
    } else {
      range.value = String(minutes);
      setScrubberLabel(fmtHm(minutes));
    }
    if (p < 1) markTravelRaf = requestAnimationFrame(frame);
  };
  markTravelRaf = requestAnimationFrame(frame);
}

// The same slide for the departure advice. It counts as a marker travel for the
// caller: a move of ours, not a drag.
export function travelTo(minutes) {
  travelScrubberTo(document.getElementById('scrubber-range'), minutes);
}

function initScrubber() {
  if (scrubberInited) return;
  scrubberInited = true;
  const range = document.getElementById('scrubber-range');
  // A real drag also cancels a marker travel in flight: the user has taken the
  // thumb back and should win. Safe to key off `input` because setting `value`
  // from JS doesn't fire it, so this only ever sees genuine interaction.
  range.addEventListener('input', () => {
    cancelAnimationFrame(markTravelRaf);
    scrubOnChange(Number(range.value));
  });

  // Clicking the marker travels to the minute it marks.
  const mark = document.getElementById('scrubber-mark');
  mark?.addEventListener('click', () => {
    if (scrubMarkMinutes === null) return;
    travelScrubberTo(range, scrubMarkMinutes);
    // Restart rather than stack: a rapid second click should spin again, not
    // be swallowed because the class is still there from the first.
    mark.classList.remove('spin');
    void mark.offsetWidth; // reflow, so re-adding the class restarts the animation
    mark.classList.add('spin');
  });
  mark?.addEventListener('animationend', () => mark.classList.remove('spin'));
  // Still needed alongside the observer below: a media query that changes
  // --drawer-peek moves the *collapsed* dock point without changing the
  // drawer's own box, so the observer would never fire for it.
  window.addEventListener('resize', updateScrubberPosition);
  // Setting the scrubber's `bottom` never resizes the drawer, so this cannot
  // feed back into itself.
  const drawer = document.getElementById('results');
  if (drawer && typeof ResizeObserver === 'function') {
    new ResizeObserver(updateScrubberPosition).observe(drawer);
  }
}

// Half the range thumb's width. A native thumb's centre travels from
// min + half a thumb to max - half a thumb, not edge to edge, so a marker
// placed at a raw percentage of the track sits a few pixels off from the
// time the thumb reads there. Kept in sync with #scrubber-range in main.css.
const SCRUBBER_THUMB_HALF_PX = 8;

// Pins the eclipse marker over the minute it marks, or hides it when there's
// nothing to mark — including the case where the marked minute falls outside
// the day's sunrise..sunset bounds, where it would otherwise clamp to an end
// of the track and point at the wrong time.
function setScrubberMark(bounds) {
  const el = document.getElementById('scrubber-mark');
  const mark = bounds.mark;
  const inRange = mark && mark.minutes >= bounds.min && mark.minutes <= bounds.max && bounds.max > bounds.min;
  el.classList.toggle('on', !!inRange);
  scrubMarkMinutes = inRange ? mark.minutes : null;
  if (!inRange) return;
  const frac = (mark.minutes - bounds.min) / (bounds.max - bounds.min);
  el.style.left = `calc(${SCRUBBER_THUMB_HALF_PX}px + (100% - ${SCRUBBER_THUMB_HALF_PX * 2}px) * ${frac})`;
  el.title = mark.label;
  el.setAttribute('aria-label', mark.label);
}

// points: see sunRibbon.js#ribbonGradient. Null goes back to the plain rail.
export function setScrubberRibbon(points) {
  const range = document.getElementById('scrubber-range');
  const gradient = points ? ribbonGradient(points, {
    min: Number(range.min), max: Number(range.max), inset: SCRUBBER_THUMB_HALF_PX,
  }) : '';
  if (gradient) range.style.setProperty('--ribbon', gradient);
  else range.style.removeProperty('--ribbon');
}

// bounds: { min, max, value, label } in minutes-since-local-midnight (see
// timezone.js#minutesInZone / helpers.js#fmtHm), plus an optional
// mark: { minutes, label } drawn above the track at that minute.
// onScrub(minutes, source) fires on every drag tick, and on every frame of a
// marker travel — where source is 'mark' and is otherwise undefined.
export function showScrubber(bounds, onScrub) {
  initScrubber();
  scrubOnChange = onScrub;
  const range = document.getElementById('scrubber-range');
  range.min   = String(bounds.min);
  range.max   = String(bounds.max);
  range.value = String(bounds.value);
  document.getElementById('scrubber-min').textContent = tr('scrubber_sunrise', { time: fmtHm(bounds.min) });
  document.getElementById('scrubber-max').textContent = tr('scrubber_sunset', { time: fmtHm(bounds.max) });
  setScrubberLabel(bounds.label);
  setScrubberMark(bounds);
  document.getElementById('time-scrubber').classList.add('on');
  updateScrubberPosition();
}

export function setScrubberLabel(label) {
  document.getElementById('scrubber-time').textContent = label;
  document.getElementById('scrubber-range').setAttribute('aria-valuetext', label);
}

export function hideScrubber() {
  document.getElementById('time-scrubber').classList.remove('on');
}

// As it was left: same bounds, same instant, same callback.
export function reshowScrubber() {
  document.getElementById('time-scrubber').classList.add('on');
  updateScrubberPosition();
}
