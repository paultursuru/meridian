import { test, expect } from './fixtures';

// "Se retrouver à mi-chemin": two starts, and a spot near the middle, one in
// the sun and one in the shade.

const A = { lat: 46.5200, lng: 6.6300 };
const B = { lat: 46.5200, lng: 6.6440 };
const MOBILE = { width: 390, height: 844 };
const TRIP = `/?from=${A.lat},${A.lng}&fromq=Gare&to=${B.lat},${B.lng}&toq=Ouchy&dt=2026-07-28T14:00`;
const MEET = `${TRIP}&meet=1`;

test.use({ viewport: MOBILE });

// A block south of the street, east of its middle: that stretch is shaded.
const M = 1 / 111000;
const block = {
  verts: [[6.6374, -40], [6.6384, -40], [6.6384, -4], [6.6374, -4]].map(([lng, m]) => ({ lat: A.lat + m * M, lng })),
  centroid: { lat: A.lat - 22 * M, lng: 6.6379 }, radius: 45, height: 60, hasHeight: true,
};

// A single straight route, whichever way it is asked for.
async function mockUpstreams(page) {
  const mocks = { bodies: [], fail: false };
  await page.route('https://nominatim.openstreetmap.org/reverse**', route => route.fulfill({
    json: { display_name: 'Lausanne, Suisse', address: { road: 'Rue du Petit-Chêne', city: 'Lausanne', country_code: 'ch' } },
  }));
  await page.route('https://nominatim.openstreetmap.org/search**', (route) => {
    const p = /ouchy/i.test(new URL(route.request().url()).searchParams.get('q')) ? B : A;
    return route.fulfill({ json: [{ lat: String(p.lat), lon: String(p.lng), display_name: 'x', address: { country_code: 'ch' } }] });
  });
  await page.route('https://photon.komoot.io/**', route => route.fulfill({ json: { features: [{
    geometry: { type: 'Point', coordinates: [6.6310, 46.5200] },
    properties: { name: 'Flon', city: 'Lausanne', countrycode: 'CH', country: 'Suisse' },
  }] } }));
  await page.route('**/api/buildings**', route => route.fulfill({ json: [block] }));
  await page.route('**/api/route**', (route) => {
    const body = route.request().postDataJSON();
    mocks.bodies.push(body);
    if (mocks.fail) return route.fulfill({ status: 404, json: {} });
    const [from, to = [from[0] + 0.004, from[1]]] = body.coordinates;
    const coordinates = Array.from({ length: 21 }, (_, i) => [from[0] + (to[0] - from[0]) * i / 20, from[1] + (to[1] - from[1]) * i / 20, 400]);
    return route.fulfill({ json: { features: [{ geometry: { type: 'LineString', coordinates }, properties: { summary: { distance: 1070, duration: 1200 } } }] } });
  });
  return mocks;
}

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
async function chooseMeet(page) {
  await page.click('#actions-btn');
  await page.click('#meet-btn');
}
const spotPin = page => page.locator('#map .map-pin.via');
const isMeeting = page => expect(page).toHaveURL(/[?&]meet=1/, { timeout: 20_000 });

test('a single route gives two spots, and the pin follows the tab', async ({ page }) => {
  const { bodies } = await open(page, `${MEET}&r=sunny`);
  expect(bodies).toHaveLength(1);
  await expect(page.locator('#tabs')).toBeVisible();
  await expect(page.locator('#sunny-sun-pct')).toHaveText(/^100/);
  await expect(page.locator('#sunny-delta')).toHaveText(/^\d+\smin\sdepuis\sGare · \d+\smin\sdepuis\sOuchy$/);
  await expect(page.locator('#tab-sunny .meet-ratio')).toBeVisible();
  await expect(spotPin(page)).toHaveCount(1);
  await expect(page.locator('#map .map-pin')).toHaveCount(3);
  const sunny = await spotPin(page).boundingBox();

  await page.click('#tab-btn-shady');
  await expect(page.locator('#shady-shade-pct')).not.toHaveText(/^0/);
  await expect(spotPin(page)).toHaveCount(1);
  // The shade starts 30 m east of the middle: some 5 px at this zoom.
  expect((await spotPin(page).boundingBox()).x).toBeGreaterThan(sunny.x + 2);
});

test('scrubbing keeps one spot and the link', async ({ page }) => {
  await open(page, MEET);
  await page.locator('#scrubber-range').press('ArrowRight');
  await expect(page).not.toHaveURL(/T14%3A00/);
  await isMeeting(page);
  await expect(spotPin(page)).toHaveCount(1);
});

test('from the menu, the trip on screen becomes a meeting, and the chip takes it back', async ({ page }) => {
  const { bodies } = await open(page, `${TRIP}&via=46.521,6.637&viaq=Parc`);
  bodies.length = 0;
  await chooseMeet(page);
  await isMeeting(page);
  await loaded(page);
  await expect(page).not.toHaveURL(/via=/);
  expect(bodies).toHaveLength(1);
  await expect(page.locator('#form-summary')).toHaveAccessibleName(/Gare par Rendez-vous à mi-chemin et Ouchy/);

  await page.click('#form-summary');
  await expect(page.getByLabel('Autre départ')).toHaveValue('Ouchy');
  await expect(page.locator('#add-via')).toBeHidden();
  await expect(page.locator('#swap-btn')).toBeHidden();
  await page.click('#meet-off');
  await expect(page).not.toHaveURL(/meet=/, { timeout: 20_000 });
  await expect(page.locator('#summary-end')).toHaveText('Ouchy');
  await expect(page.getByLabel('Autre départ')).toHaveCount(0);
  await expect(spotPin(page)).toHaveCount(0);
});

test('taken back while the first search runs, it gives a plain trip', async ({ page }) => {
  await mockUpstreams(page);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/route**', async (route) => { await gate; return route.fallback(); });
  const asked = page.waitForRequest('**/api/route**');
  await page.goto(MEET);
  await asked;
  await page.click('#meet-off');
  release();
  await loaded(page);
  await expect(page).not.toHaveURL(/meet=/);
  await expect(spotPin(page)).toHaveCount(0);
});

test('from the empty app, it asks for the two starts', async ({ page }) => {
  await mockUpstreams(page);
  await page.goto('/');
  await chooseMeet(page);
  await expect(page.locator('#inp-start')).toBeFocused();
  await page.click('#search-btn');
  await expect(page.getByText('Indiquez les deux points de départ.')).toBeVisible();
  await page.fill('#inp-start', 'Gare');
  await page.keyboard.press('Escape');
  await page.fill('#inp-end', 'Ouchy');
  await page.keyboard.press('Escape');
  await page.click('#search-btn');
  await isMeeting(page);

  await page.goBack();
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#meet-off')).toBeHidden();
});

test('correcting one place keeps the meeting', async ({ page }) => {
  await open(page, MEET);
  await page.click('#form-summary');
  await page.fill('#inp-start', 'Flon');
  await page.locator('.ac-dropdown:visible .ac-item').first().click();
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#meet-off')).toBeVisible();
  await page.click('#search-btn');
  await isMeeting(page);
});

test('when the search fails, the trip comes back as it was', async ({ page }) => {
  const mocks = await open(page, TRIP);
  mocks.fail = true;
  await chooseMeet(page);
  await expect(page.getByText('Impossible de calculer un itinéraire')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#results')).toHaveClass(/\bon\b/);
  await expect(page).not.toHaveURL(/meet=/);
  await page.click('#form-summary');
  await expect(page.locator('#meet-off')).toBeHidden();
  await expect(page.locator('#swap-btn')).toBeVisible();
});

test('after a stroll, only the other person\'s place is asked for', async ({ page }) => {
  await open(page, `/?from=${A.lat},${A.lng}&fromq=Gare&to=${A.lat},${A.lng}&toq=Gare&dt=2026-07-28T14:00&loop=20`);
  await chooseMeet(page);
  await expect(page.locator('#inp-start')).toHaveValue('Gare');
  await expect(page.locator('#inp-end')).toHaveValue('');
  await expect(page.locator('#inp-end')).toBeFocused();
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
});

test('at night, the fairest spot, without sun figures', async ({ page }) => {
  await mockUpstreams(page);
  await page.goto(MEET.replace('T14:00', 'T23:30'));
  await expect(page.locator('#night-note')).toContainText('le point le plus équitable', { timeout: 20_000 });
  await expect(page.locator('#sunny-delta')).toHaveText('10 min depuis Gare · 10 min depuis Ouchy');
  await expect(spotPin(page)).toHaveCount(1);
});

for (const lang of ['', 'de/', 'it/', 'rm/', 'en/']) {
  test(`the menu and the chip fit a 320px screen on /${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/${lang}`);
    await page.click('#actions-btn');
    const menu = await page.locator('#actions-menu').boundingBox();
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(320);
    await page.click('#meet-btn');
    const { gap, height } = await page.evaluate(() => {
      const chip = document.getElementById('meet-off').getBoundingClientRect();
      return { gap: chip.left - document.querySelector('#wrap-end .input-label').getBoundingClientRect().right, height: chip.height };
    });
    expect(gap).toBeGreaterThanOrEqual(4);
    expect(height).toBeGreaterThanOrEqual(24);
  });
}
