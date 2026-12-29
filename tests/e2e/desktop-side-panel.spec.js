import { test, expect, transitionsDone } from './fixtures';

// From 900px up the search and the results make a column over the left of the
// map instead of stretching the bottom sheet across the window. What these pin is
// the part that is easy to break from either side of the breakpoint — both
// routes visible at once without tabs, and nothing (route or scrubber) left
// underneath the panel.

const START = '46.5197,6.6323';
const END = '46.5250,6.6400';
const SEARCH_URL = `/?from=${START}&to=${END}&dt=2026-07-28T14:00`;

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };

async function mockUpstreams(page) {
  await page.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({
    json: { display_name: 'Lausanne, Suisse', address: { country_code: 'ch' } },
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
}

async function search(page, viewport) {
  await page.setViewportSize(viewport);
  await mockUpstreams(page);
  await page.goto(SEARCH_URL);
  await expect(page.locator('#results')).toHaveClass(/on/, { timeout: 20_000 });
  await expect(page.locator('#time-scrubber')).toHaveClass(/on/);
  // The panel and the scrubber slide in over 0.32s. A fixed wait was not
  // enough on a loaded runner, where the page's frames lag the clock.
  await transitionsDone(page);
}

test('both routes are on screen at once, with no tabs to alternate between', async ({ page }) => {
  await search(page, DESKTOP);

  await expect(page.locator('#tabs')).toBeHidden();
  await expect(page.locator('#tab-sunny')).toBeVisible();
  await expect(page.locator('#tab-shady')).toBeVisible();
  // The stat each card exists for, not just the card's box.
  await expect(page.locator('#sunny-sun-pct')).toBeVisible();
  await expect(page.locator('#shady-sun-pct')).toBeVisible();
  // Expanded-only on mobile; there is nothing to expand here, so the details
  // have to be out already.
  await expect(page.locator('#sunny-dist')).toBeVisible();
  await expect(page.locator('#shady-dist')).toBeVisible();
});

test('the results are docked under the search, in a column on the left of the map', async ({ page }) => {
  await search(page, DESKTOP);

  const box = await page.evaluate(() => {
    const r = (sel) => {
      const b = document.querySelector(sel).getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width };
    };
    return { form: r('#search-panel'), panel: r('#results'), map: r('#map'), scrubber: r('#time-scrubber') };
  });

  expect(box.panel.left).toBe(box.form.left);
  expect(box.panel.width).toBe(box.form.width);
  expect(box.panel.width).toBeLessThanOrEqual(420);
  expect(box.panel.top - box.form.bottom).toBeCloseTo(8, 0);
  expect(box.panel.bottom).toBeLessThanOrEqual(box.map.bottom);
  expect(box.map.bottom - box.panel.bottom).toBeLessThanOrEqual(12.5);
  // The map runs under the column.
  expect(box.map.left).toBe(0);
  expect(box.map.top).toBeLessThan(box.form.top);
  // The scrubber sits inside the panel instead of spanning the window.
  expect(box.scrubber.right).toBeLessThanOrEqual(box.panel.right);
  expect(box.scrubber.bottom).toBeLessThanOrEqual(box.panel.bottom);
});

test('the fitted route stays clear of the panel', async ({ page }) => {
  await search(page, DESKTOP);

  const box = await page.evaluate(() => {
    // Same exclusion as map-small-viewport.spec.js: .route-casing carries a
    // blur filter, so its rect is the filter region rather than the stroke.
    const segs = Array.from(document.querySelectorAll('.leaflet-overlay-pane path:not(.route-casing)'))
      .map(p => p.getBoundingClientRect());
    return {
      routeLeft: Math.min(...segs.map(r => r.left)),
      panelRight: document.getElementById('results').getBoundingClientRect().right,
    };
  });

  expect(box.routeLeft).toBeGreaterThanOrEqual(box.panelRight);
});

test('both cards fit above the scrubber in a window 800px high', async ({ page }) => {
  await search(page, DESKTOP);
  const card = await page.locator('#tab-shady').boundingBox();
  const scrubber = await page.locator('#time-scrubber').boundingBox();
  expect(card.y + card.height).toBeLessThanOrEqual(scrubber.y);
});

test('a stop added to the form pushes the results down', async ({ page }) => {
  await search(page, DESKTOP);
  const before = await page.locator('#results').boundingBox();
  await page.click('#add-via');
  await expect.poll(async () => (await page.locator('#results').boundingBox()).y).toBeGreaterThan(before.y + 50);
  const form = await page.locator('#search-panel').boundingBox();
  const after = await page.locator('#results').boundingBox();
  expect(after.y - (form.y + form.height)).toBeCloseTo(8, 0);
  expect(after.y + after.height).toBeCloseTo(before.y + before.height, 0);
});

test('the date fields open in the form, above the results', async ({ page }) => {
  await search(page, DESKTOP);
  await page.click('#depart-toggle');
  await expect(page.locator('#depart-confirm')).toBeVisible();
  await expect.poll(async () => {
    const pop = await page.locator('#depart-popover').boundingBox();
    return (await page.locator('#results').boundingBox()).y - (pop.y + pop.height);
  }).toBeGreaterThan(0);
});

test('the column starts at 900px, and the drawer layout goes up to it', async ({ page }) => {
  const box = async (width) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    return page.locator('#search-panel').boundingBox();
  };
  expect((await box(899)).width).toBeGreaterThan(850);
  expect((await box(900)).width).toBe(380);
  // The intro and the zoom buttons keep clear of it.
  for (const id of ['#app-description', '.leaflet-control-zoom']) {
    expect((await page.locator(id).boundingBox()).x, id).toBeGreaterThanOrEqual(392);
  }
});

test('clicking a card selects that route', async ({ page }) => {
  await search(page, DESKTOP);

  // Whichever the preselect chose, click the other one.
  const sunnyActive = await page.locator('#tab-sunny').evaluate(el => el.classList.contains('active'));
  const other = sunnyActive ? 'shady' : 'sunny';

  await page.click(`#tab-${other} .pane-title`);
  await expect(page.locator(`#tab-${other}`)).toHaveClass(/active/);
  await expect(page.locator(`#tab-${sunnyActive ? 'sunny' : 'shady'}`)).not.toHaveClass(/active/);
  // The tabs that say so on a phone are hidden here: the titles say it.
  await expect(page.locator(`#tab-${other} .pane-title`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(`#tab-${sunnyActive ? 'sunny' : 'shady'} .pane-title`)).toHaveAttribute('aria-pressed', 'false');
});

test('the card not selected keeps its text as legible as the selected one', async ({ page }) => {
  await search(page, DESKTOP);

  // Dimming the whole card took its small text under 4.5:1.
  for (const pane of ['#tab-sunny', '#tab-shady']) {
    await expect(page.locator(pane)).toHaveCSS('opacity', '1');
  }
  const labelColour = sel => page.locator(`${sel} .stat-lbl`).first().evaluate(el => getComputedStyle(el).color);
  expect(await labelColour('.tab-pane:not(.active)')).toBe(await labelColour('.tab-pane.active'));
});

test('the overcast note heads the panel, every other note sits under the route cards', async ({ page }) => {
  // 20:30 local is a low sun (grazing note) under a fully overcast forecast
  // (weather note), on top of the height-data note every search gets: one of
  // each family. The sky changes how to read both routes, so it comes first.
  await page.setViewportSize(DESKTOP);
  await mockUpstreams(page);
  // After mockUpstreams: the last route registered answers first. The app
  // only asks for a forecast within its window, so the page's clock is set to
  // that morning; the hours are unix seconds, as the app requests them.
  await page.clock.setFixedTime(new Date('2026-08-13T08:00:00+02:00'));
  const hour = (iso) => Date.parse(iso) / 1000;
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({
    json: { hourly: { time: [hour('2026-08-13T20:00:00+02:00'), hour('2026-08-13T21:00:00+02:00')], cloud_cover: [95, 95], temperature_2m: [18, 17] } },
  }));
  await page.goto(`/?from=${START}&to=${END}&dt=2026-08-13T20:30`);
  await expect(page.locator('#results')).toHaveClass(/on/, { timeout: 20_000 });
  await expect(page.locator('#grazing-sun-note')).toHaveClass(/on/);
  await transitionsDone(page);

  const tops = await page.evaluate(() => {
    const top = (sel) => document.querySelector(sel).getBoundingClientRect().top;
    return {
      cardsStart: document.getElementById('tab-sunny').getBoundingClientRect().top,
      cardsEnd: document.getElementById('tab-shady').getBoundingClientRect().bottom,
      weather: top('#weather-note'),
      notes: ['#grazing-sun-note', '#quality-note']
        .filter(s => document.querySelector(s).classList.contains('on'))
        .map(s => top(s)),
    };
  });

  await expect(page.locator('#weather-note')).toHaveClass(/on/);
  expect(tops.weather).toBeLessThan(tops.cardsStart);
  expect(tops.notes.length).toBe(2);
  for (const t of tops.notes) expect(t).toBeGreaterThanOrEqual(tops.cardsEnd);
  // And in the order they are stacked in, not scattered.
  expect([...tops.notes].sort((a, b) => a - b)).toEqual(tops.notes);
});

test('the results fold away and come back, and the search stays', async ({ page }) => {
  await search(page, DESKTOP);

  await page.click('#panel-toggle');
  await transitionsDone(page);
  let box = await page.evaluate(() => ({
    panel: document.getElementById('results').getBoundingClientRect().right,
    scrubber: document.getElementById('time-scrubber').getBoundingClientRect().right,
    toggle: document.getElementById('panel-toggle').getBoundingClientRect().left,
  }));
  // Panel and its scrubber both off the left edge; the way back stays put.
  expect(box.panel).toBeLessThanOrEqual(1);
  expect(box.scrubber).toBeLessThanOrEqual(1);
  expect(box.toggle).toBeLessThanOrEqual(1);
  await expect(page.locator('#panel-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#inp-start')).toBeVisible();

  await page.click('#panel-toggle');
  await transitionsDone(page);
  box = await page.evaluate(() => ({
    panel: document.getElementById('results').getBoundingClientRect().right,
  }));
  expect(box.panel).toBeGreaterThan(300);
  await expect(page.locator('#panel-toggle')).toHaveAttribute('aria-expanded', 'true');
});

test('below the breakpoint it is still the bottom sheet', async ({ page }) => {
  await search(page, MOBILE);

  await expect(page.locator('#tabs')).toBeVisible();
  // One pane at a time — which one is the preselect's call, so count instead.
  await expect(page.locator('.tab-pane:visible')).toHaveCount(1);
  await expect(page.locator('.pane-title').first()).toBeHidden();
  await expect(page.locator('#panel-toggle')).toBeHidden(); // the handle is the control here
  await expect(page.locator('.tab-pane.active .stat-val').first()).toBeHidden(); // details need expanding

  const box = await page.evaluate(() => {
    const r = (sel) => document.querySelector(sel).getBoundingClientRect();
    return { panel: r('#results'), scrubber: r('#time-scrubber'), width: window.innerWidth };
  });
  expect(box.panel.width).toBe(box.width);
  // Still floating above the sheet rather than docked inside it.
  expect(box.scrubber.bottom).toBeLessThanOrEqual(box.panel.top);
});
