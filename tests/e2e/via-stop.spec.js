import { test, expect, transitionsDone } from './fixtures';

// One stop on the way: added from the map or from the form.

const START = { lat: 46.5197, lng: 6.6323 };
const END = { lat: 46.5250, lng: 6.6400 };
const STOP = { lat: 46.5290, lng: 6.6250 };
const MOBILE = { width: 390, height: 844 };
const TRIP = `/?from=${START.lat},${START.lng}&fromq=Gare&to=${END.lat},${END.lng}&toq=Ouchy&dt=2026-07-28T14:00`;
const TRIP_VIA = `${TRIP}&via=${STOP.lat},${STOP.lng}&viaq=Parc`;

test.use({ viewport: MOBILE });

// Two ways per leg, on either side of the straight line.
async function mockUpstreams(page) {
  const calls = [];
  const state = { fail: false };
  await page.route('https://nominatim.openstreetmap.org/reverse**', route => route.fulfill({
    json: { display_name: 'Lausanne, Suisse', address: { road: 'Rue du Petit-Chêne', city: 'Lausanne', country_code: 'ch' } },
  }));
  await page.route('https://nominatim.openstreetmap.org/search**', route => route.fulfill({
    json: [{ lat: String(STOP.lat), lon: String(STOP.lng), display_name: 'Parc', address: { country_code: 'ch' } }],
  }));
  await page.route('https://photon.komoot.io/**', route => route.fulfill({ json: { features: [{
    geometry: { type: 'Point', coordinates: [6.6300, 46.5210] },
    properties: { name: 'Flon', city: 'Lausanne', countrycode: 'CH', country: 'Suisse' },
  }] } }));
  await page.route('**/api/route**', (route) => {
    const [a, b] = route.request().postDataJSON().coordinates;
    calls.push([a, b]);
    if (state.fail) return route.fulfill({ status: 404, json: {} });
    const way = d => ({
      geometry: { type: 'LineString', coordinates: [[...a, 400], [(a[0] + b[0]) / 2 + d, (a[1] + b[1]) / 2 + d, 400], [...b, 400]] },
      properties: { summary: { distance: 900, duration: 700 } },
    });
    return route.fulfill({ json: { features: [way(0.001), way(-0.001)] } });
  });
  return { calls, state };
}

const point = ({ lat, lng }) => [lng, lat];
async function loaded(page) {
  await expect(page.locator('#time-scrubber')).toHaveClass(/on/, { timeout: 20_000 });
  await expect(page.locator('#search-btn')).toBeEnabled();
}
async function open(page, url) {
  const mocks = await mockUpstreams(page);
  await page.goto(url);
  await loaded(page);
  return mocks;
}
async function openPickMenu(page, x = 60, y = 260) {
  await expect(page.locator('#map-splash')).toHaveClass(/hidden/, { timeout: 20_000 });
  await page.waitForFunction(() => !document.querySelector('#map .leaflet-zoom-anim'));
  await page.waitForTimeout(300);
  await page.mouse.click(x, y);
}

test('a point on the map joins the trip on screen, which keeps its ends and its time', async ({ page }) => {
  const { calls } = await open(page, TRIP);
  calls.length = 0;
  await openPickMenu(page);
  await page.getByRole('button', { name: 'Ajouter au trajet' }).click();

  await expect(page).toHaveURL(/[?&]via=/, { timeout: 20_000 });
  await loaded(page);
  expect(calls).toHaveLength(2);
  expect(calls[0][0]).toEqual(point(START));
  expect(calls[0][1]).toEqual(calls[1][0]);
  expect(calls[1][1]).toEqual(point(END));
  await expect(page).toHaveURL(/fromq=Gare.*toq=Ouchy.*dt=2026-07-28T14%3A00/);
  await expect(page.locator('.map-pin.via')).toHaveCount(1);
  await expect(page.locator('#map .map-pin')).toHaveCount(3);
  await expect(page.locator('#summary-via')).toHaveText('Rue du Petit-Chêne');
  await expect(page.locator('#form-summary')).toHaveAccessibleName(/Gare par Rue du Petit-Chêne vers Ouchy/);

  // The next one moves it: there is a single stop.
  await openPickMenu(page);
  await page.getByRole('button', { name: 'Déplacer l\'étape ici' }).click();
  await expect.poll(() => calls.length).toBe(4);
  await loaded(page);
  await expect(page.locator('.map-pin.via')).toHaveCount(1);
});

test('the map only offers a stop once there is a trip', async ({ page }) => {
  await mockUpstreams(page);
  await page.goto('/');
  await page.click('#app-description-close');
  await openPickMenu(page);
  await expect(page.locator('.pick-btn')).toHaveCount(2);
});

test('typed in the form, a stop is searched like the ends', async ({ page }) => {
  const { calls } = await open(page, TRIP);
  await page.click('#form-summary');
  await expect(page.locator('#inp-via')).toBeHidden();
  await page.click('#add-via');
  await expect(page.locator('#inp-via')).toBeFocused();
  await expect(page.locator('#add-via')).toBeHidden();
  calls.length = 0;
  await page.fill('#inp-via', 'Parc');
  await page.press('#inp-via', 'Enter');
  await expect(page).toHaveURL(/via=46\.52900%2C6\.62500&viaq=Parc/, { timeout: 20_000 });
  expect(calls).toEqual([[point(START), point(STOP)], [point(STOP), point(END)]]);
});

test('a stop left empty changes nothing', async ({ page }) => {
  const { calls } = await open(page, TRIP);
  await page.click('#form-summary');
  await page.click('#add-via');
  calls.length = 0;
  await page.press('#inp-via', 'Enter');
  await expect.poll(() => calls.length).toBe(1);
  await loaded(page);
  await expect(page).not.toHaveURL(/via=/);
});

test('a shared link opens with its stop, all of the walk in view, and scrubbing keeps the pin', async ({ page }) => {
  const { calls } = await open(page, TRIP_VIA);
  expect(calls).toEqual([[point(START), point(STOP)], [point(STOP), point(END)]]);
  await transitionsDone(page);
  const { boxes, drawer, width } = await page.evaluate(() => ({
    boxes: [...document.querySelectorAll('.route-casing')].map(p => p.getBoundingClientRect().toJSON()),
    drawer: document.getElementById('results').getBoundingClientRect().top,
    width: innerWidth,
  }));
  expect(boxes.length).toBeGreaterThan(0);
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(box.bottom).toBeLessThanOrEqual(drawer);
  }
  await page.locator('#scrubber-range').press('ArrowRight');
  await expect(page).not.toHaveURL(/dt=2026-07-28T14%3A00/);
  await expect(page).toHaveURL(/[?&]via=/);
  await expect(page.locator('.map-pin.via')).toHaveCount(1);
});

test('correcting one end keeps the stop', async ({ page }) => {
  await open(page, TRIP_VIA);
  await page.click('#form-summary');
  await page.fill('#inp-start', 'Flon');
  await page.locator('.ac-dropdown:visible .ac-item').first().click();
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#inp-via')).toHaveValue('Parc');
  await expect(page.locator('#map .map-pin')).toHaveCount(3);
});

test('removing the stop searches the trip without it', async ({ page }) => {
  const { calls } = await open(page, TRIP_VIA);
  await page.click('#form-summary');
  calls.length = 0;
  await page.getByRole('button', { name: 'Retirer l\'étape' }).click();
  await expect(page).not.toHaveURL(/via=/, { timeout: 20_000 });
  await loaded(page);
  expect(calls).toEqual([[point(START), point(END)]]);
  await expect(page.locator('.map-pin.via')).toHaveCount(0);
  await expect(page.locator('#summary-via')).toBeHidden();
});

test('a stop with no way to it leaves the trip as it was', async ({ page }) => {
  const { state } = await open(page, TRIP);
  state.fail = true;
  await openPickMenu(page);
  await page.getByRole('button', { name: 'Ajouter au trajet' }).click();
  await expect(page.getByText('Impossible de calculer un itinéraire')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#results')).toHaveClass(/\bon\b/);
  await expect(page).not.toHaveURL(/via=/);
  await expect(page.locator('#inp-via')).toHaveValue('');
  await expect(page.locator('.map-pin.via')).toHaveCount(0);
});

test('Back empties the stop with the rest', async ({ page }) => {
  await mockUpstreams(page);
  await page.goto('/');
  await page.fill('#inp-start', 'Gare');
  await page.keyboard.press('Escape');
  await page.fill('#inp-end', 'Ouchy');
  await page.keyboard.press('Escape');
  await page.click('#add-via');
  await page.fill('#inp-via', 'Parc');
  await page.press('#inp-via', 'Enter');
  await loaded(page);
  await page.goBack();
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#inp-via')).toBeHidden();
  await expect(page.locator('#inp-via')).toHaveValue('');
  await expect(page.locator('#add-via')).toBeVisible();
  await expect(page.locator('#map .map-pin')).toHaveCount(0);
});

test('a stop on a loop replaces its duration, which comes back without it', async ({ page }) => {
  const mocks = await mockUpstreams(page);
  await page.unroute('**/api/route**');
  const bodies = [];
  await page.route('**/api/route**', (route) => {
    const body = route.request().postDataJSON();
    bodies.push(body);
    const [lng, lat] = body.coordinates[0];
    const [toLng, toLat] = body.coordinates[1] ?? [lng, lat];
    const d = 0.002 * (body.options?.round_trip.seed ?? 1);
    route.fulfill({ json: { features: [{
      geometry: { type: 'LineString', coordinates: [[lng, lat, 400], [lng + d, lat, 400], [lng + d, lat + 0.003, 400], [toLng, toLat, 400]] },
      properties: { summary: { distance: 1600, duration: 1200 } },
    }] } });
  });
  expect(mocks.calls).toHaveLength(0);
  await page.goto(`/?from=${START.lat},${START.lng}&fromq=Gare&to=${START.lat},${START.lng}&toq=Gare&dt=2026-07-28T14:00&loop=20`);
  await loaded(page);
  bodies.length = 0;

  await openPickMenu(page);
  await page.getByRole('button', { name: 'Ajouter au trajet' }).click();
  await expect(page).toHaveURL(/[?&]via=/, { timeout: 20_000 });
  await loaded(page);
  expect(bodies).toHaveLength(2);
  expect(bodies.some(b => b.options)).toBe(false);
  await expect(page).not.toHaveURL(/loop=/);
  await expect(page.locator('.map-pin.end')).toHaveCount(0);

  await page.click('#form-summary');
  bodies.length = 0;
  await page.click('#clear-via');
  await expect(page).toHaveURL(/loop=20/, { timeout: 20_000 });
  expect(bodies).toHaveLength(5);
});

for (const width of [320, 390]) {
  test(`the swap button moves beside the stop, on screen and for the keyboard, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const box = id => page.locator(id).boundingBox();
    const middle = ({ y, height }) => y + height / 2;
    const between = await box('#swap-btn');

    await page.click('#add-via');
    const [swap, stop, end] = [await box('#swap-btn'), await box('#inp-via'), await box('#inp-end')];
    expect(swap.x).toBeGreaterThan(stop.x + stop.width);
    expect(swap.x + swap.width).toBeCloseTo(end.x + end.width, 0);
    expect(middle(swap)).toBeCloseTo(middle(stop), 0);

    await page.fill('#inp-start', 'Gare');
    await page.fill('#inp-end', 'Ouchy');
    await page.fill('#inp-via', 'Parc');
    for (const id of ['#clear-via', '#swap-btn', '#inp-end']) {
      await page.keyboard.press('Tab');
      await expect(page.locator(id)).toBeFocused();
    }
    await page.click('#swap-btn');
    await expect(page.locator('#inp-start')).toHaveValue('Ouchy');
    await expect(page.locator('#inp-via')).toHaveValue('Parc');
    await expect(page.locator('#inp-end')).toHaveValue('Gare');

    await page.click('#clear-via');
    expect(await box('#swap-btn')).toEqual(between);
  });
}

for (const lang of ['', 'de/', 'it/', 'rm/', 'en/']) {
  test(`the stop button clears the label and the swap button at 320px and on a wide screen on /${lang}`, async ({ page }) => {
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(`/${lang}`);
      const gaps = await page.evaluate(() => {
        const box = s => document.querySelector(s).getBoundingClientRect();
        const add = box('#add-via'), swap = box('#swap-btn');
        return { label: add.left - box('#wrap-end .input-label').right, swap: add.left - swap.right, height: add.height };
      });
      expect(gaps.label, `${width}px`).toBeGreaterThanOrEqual(4);
      expect(gaps.swap, `${width}px`).toBeGreaterThanOrEqual(4);
      expect(gaps.height).toBeGreaterThanOrEqual(24);
    }
  });
}
