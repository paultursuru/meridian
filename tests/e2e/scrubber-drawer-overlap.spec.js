import { test, expect } from '@playwright/test';

// Reported 2026-08-06: scrubbing into the grazing-sun window made the note
// appear, which grew the *expanded* drawer under a scrubber that stayed where
// it was, so the drawer covered the control the user was still dragging.
// Collapsing and re-expanding fixed it, which is what identified the cause:
// updateScrubberPosition (ui.js) reads drawer.offsetHeight for the expanded
// case but only ran on expand/collapse and window resize, never on a content
// change. A ResizeObserver on #results now covers it.
//
// The same class of bug is reachable without the grazing note at all: the
// vegetation-failed line and the weather note both land after their background
// fetches resolve. This spec pins the invariant rather than the one trigger.

const START = '46.5197,6.6323';
const END = '46.5250,6.6400';
// 19:30 local is ~12° sun altitude (note hidden); scrubbing to 20:30 is ~2°
// (note shown). Both inside the scrubber's sunrise..sunset bounds.
//
// Deliberately not the 12th: that evening the eclipse note takes the grazing
// note's place on a Swiss route (sun.js#ECLIPSE_2026), which would leave this
// spec asserting on a note that can no longer appear. The invariant it guards
// is unchanged — any note growing the drawer must push the scrubber up — and
// the eclipse note is subject to it too.
const SEARCH_URL = `/?from=${START}&to=${END}&dt=2026-08-13T19:30`;

async function mockUpstreams(page) {
  await page.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({
    json: { display_name: 'Lausanne, Suisse', address: { country_code: 'ch' } },
  }));
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({
    json: { hourly: { time: [], cloud_cover: [], temperature_2m: [] } },
  }));
  await page.route('**/api/route**', route => route.fulfill({
    json: { features: [
      {
        geometry: { type: 'LineString', coordinates: [[6.6323, 46.5197, 400], [6.6360, 46.5220, 400], [6.6400, 46.5250, 400]] },
        properties: { summary: { distance: 900, duration: 700 } },
      },
      {
        geometry: { type: 'LineString', coordinates: [[6.6323, 46.5197, 400], [6.6340, 46.5240, 400], [6.6400, 46.5250, 400]] },
        properties: { summary: { distance: 1000, duration: 780 } },
      },
    ] },
  }));
  await page.route('**/api/overpass**', route => route.fulfill({
    json: { elements: [] },
  }));
  await page.route('**/api/buildings**', route => route.fulfill({
    json: { buildings: [] },
  }));
}

// Positive gap = the scrubber sits clear above the drawer's top edge.
async function gap(page) {
  return page.evaluate(() => {
    const s = document.getElementById('time-scrubber').getBoundingClientRect();
    const d = document.getElementById('results').getBoundingClientRect();
    return d.top - s.bottom;
  });
}

const drawerHeight = (page) =>
  page.evaluate(() => document.getElementById('results').getBoundingClientRect().height);

// The gap once nothing moves. The drawer and the scrubber both get there
// through CSS transitions (0.32s in main.css), which a loaded runner can
// stretch past any fixed wait, and two equal reads in a row are no proof of
// rest when the page skips frames between them. So wait until neither has a
// transition left, checked two frames on so the drawer's ResizeObserver has
// had its turn to move the scrubber.
async function settledGap(page) {
  await expect.poll(() => page.evaluate(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(['results', 'time-scrubber']
      .every(id => document.getElementById(id).getAnimations().length === 0))));
  })), { message: 'drawer and scrubber at rest' }).toBe(true);
  return gap(page);
}

// Both bottom-sheet viewports on purpose: from 900px up the drawer docks as a
// side panel with the scrubber inside it (main.css), where there is no top
// edge to be pushed under and no handle to expand. That layout has its own
// spec, desktop-side-panel.spec.js. 880 is the widest the sheet ever gets.
// Tall screens: the expanded drawer stops at half the screen, and at its cap a
// new note scrolls inside it instead of growing it, which leaves the scrubber
// nothing to follow.
for (const viewport of [
  { name: 'wide', width: 880, height: 1100 },
  { name: 'mobile', width: 390, height: 1300 },
]) {
  test(`the expanded drawer never covers the scrubber when a note appears mid-scrub (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await mockUpstreams(page);
    await page.goto(SEARCH_URL);

    await expect(page.locator('#time-scrubber')).toHaveClass(/on/, { timeout: 20_000 });
    await expect(page.locator('#grazing-sun-note')).not.toHaveClass(/on/);

    await page.click('#drawer-handle');
    await expect(page.locator('#results')).toHaveClass(/expanded/);

    expect(await settledGap(page)).toBeGreaterThanOrEqual(0);
    const withoutNote = await drawerHeight(page);

    // Scrub into the grazing window: this is what grows the drawer.
    await page.locator('#scrubber-range').evaluate(el => {
      el.value = String(20 * 60 + 30);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await expect(page.locator('#grazing-sun-note')).toHaveClass(/on/);

    // Otherwise there is nothing for the scrubber to follow, and the check
    // below passes whatever the code does.
    await expect.poll(() => drawerHeight(page)).toBeGreaterThan(withoutNote);

    // The regression: the drawer grew and the scrubber did not follow.
    expect(await settledGap(page)).toBeGreaterThanOrEqual(0);
  });
}
