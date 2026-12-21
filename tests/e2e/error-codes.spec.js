import { test, expect } from '@playwright/test';

// Every user-facing error must reach the Umami event with a code rather than
// 'unknown'. Both ends are asserted: the toast and the payload.

const LAUSANNE = { lat: 46.5171, lng: 6.6331 };
const RENENS = { lat: 46.5373, lng: 6.5853 };

// Spy on window.umami and block the real script so it cannot overwrite the
// spy. What is under test is our call sites, not Umami's delivery.
async function captureEvents(page) {
  await page.addInitScript(() => {
    window.__events = [];
    window.umami = { track: (name, data) => window.__events.push({ name, data }) };
  });
  await page.route('https://stats.meridian-way.ch/**', route => route.abort());
}

function eventsOfType(page, name) {
  return page.evaluate(n => window.__events.filter(e => e.name === n), name);
}

async function mockUpstreams(page, { orsStatus = 200, orsFeatures, unknownQuery = null, reverseEmpty = false } = {}) {
  await page.route('https://nominatim.openstreetmap.org/search**', route => {
    const q = (new URL(route.request().url()).searchParams.get('q') || '').toLowerCase();
    if (unknownQuery && q.includes(unknownQuery)) return route.fulfill({ json: [] });
    const hit = q.includes('renens') ? RENENS : LAUSANNE;
    return route.fulfill({
      json: [{ lat: String(hit.lat), lon: String(hit.lng), display_name: q, address: { country_code: 'ch' } }],
    });
  });
  await page.route('https://nominatim.openstreetmap.org/reverse**', route => route.fulfill({
    json: reverseEmpty ? {} : {
      display_name: 'Place de la Riponne, Lausanne',
      address: { road: 'Place de la Riponne', city: 'Lausanne', country: 'Suisse', country_code: 'ch' },
    },
  }));
  await page.route('https://photon.komoot.io/**', route => route.fulfill({ json: { features: [] } }));
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({
    json: { hourly: { time: [], cloud_cover: [], temperature_2m: [] } },
  }));
  await page.route('**/api/route**', route => {
    if (orsStatus !== 200) return route.fulfill({ status: orsStatus, json: { error: { message: 'upstream' } } });
    return route.fulfill({ json: { features: orsFeatures ?? [{
      geometry: { type: 'LineString', coordinates: [[LAUSANNE.lng, LAUSANNE.lat, 0], [RENENS.lng, RENENS.lat, 0]] },
      properties: { summary: { distance: 2400, duration: 1900 } },
    }] } });
  });
  await page.route('**/api/buildings**', route => route.fulfill({ json: { buildings: [] } }));
  await page.route('**/api/overpass**', route => route.fulfill({ json: { elements: [] } }));
}

async function waitForApp(page) {
  await page.waitForSelector('#inp-start[role="combobox"]');
  await page.waitForSelector('#inp-end[role="combobox"]');
}

async function search(page, from, to) {
  await page.fill('#inp-start', from);
  await page.keyboard.press('Escape');
  await page.fill('#inp-end', to);
  await page.keyboard.press('Escape');
  await page.click('#search-btn');
}

test('an unknown address reports ADDRESS_NOT_FOUND and which field failed', async ({ page }) => {
  await captureEvents(page);
  await mockUpstreams(page, { unknownQuery: 'zzzz' });
  await page.goto('/en/');
  await waitForApp(page);

  await search(page, 'lausanne gare', 'zzzz');

  await expect(page.locator('#toast')).toHaveClass(/\bon\b/);
  const [ev] = await eventsOfType(page, 'search');
  expect(ev.data.code).toBe('ADDRESS_NOT_FOUND');
  expect(ev.data.field).toBe('end');
  // The typed address stays in the message, which is never sent.
  expect(JSON.stringify(ev.data)).not.toContain('zzzz');
});

test('the failing field tells origin from destination', async ({ page }) => {
  await captureEvents(page);
  await mockUpstreams(page, { unknownQuery: 'zzzz' });
  await page.goto('/en/');
  await waitForApp(page);

  await search(page, 'zzzz', 'renens');

  await expect(page.locator('#toast')).toHaveClass(/\bon\b/);
  const [ev] = await eventsOfType(page, 'search');
  expect(ev.data).toMatchObject({ code: 'ADDRESS_NOT_FOUND', field: 'start' });
});

test('the address-not-found message shows without the "Error:" prefix', async ({ page }) => {
  await captureEvents(page);
  await mockUpstreams(page, { unknownQuery: 'zzzz' });
  await page.goto('/en/');
  await waitForApp(page);

  await search(page, 'lausanne gare', 'zzzz');

  const toast = page.locator('#toast');
  await expect(toast).toHaveText(/Address not found/i);
  await expect(toast).not.toHaveText(/^Error:/i);
});

test('an empty ORS response reports NO_ROUTE', async ({ page }) => {
  await captureEvents(page);
  await mockUpstreams(page, { orsFeatures: [] });
  await page.goto('/en/');
  await waitForApp(page);

  await search(page, 'lausanne gare', 'renens');

  await expect(page.locator('#toast')).toHaveText(/No route found/i);
  const [ev] = await eventsOfType(page, 'search');
  expect(ev.data.code).toBe('NO_ROUTE');
});

test('a routing service that is down says the addresses are fine', async ({ page }) => {
  await captureEvents(page);
  await mockUpstreams(page, { orsStatus: 503 });
  await page.goto('/en/');
  await waitForApp(page);

  await search(page, 'lausanne gare', 'renens');

  const toast = page.locator('#toast');
  await expect(toast).toHaveClass(/\bon\b/, { timeout: 15_000 }); // 1s + 3s of backoff
  await expect(toast).toHaveText(/routing service is not responding/i);
  await expect(toast).not.toHaveText(/more precise addresses/i);
  const [ev] = await eventsOfType(page, 'search');
  expect(ev.data.code).toBe('ROUTING_UNAVAILABLE');
  // The upstream status rides along: `code` alone folds 400, 404 and 502 together.
  expect(ev.data.http).toBe(503);
});

// A routing service that takes the request and never answers. The search
// used to sit on its routing status for good, with nothing to say why.
test('a route that never answers ends on the routing-unavailable message', async ({ page }) => {
  // The browser's own timer: no fake clock reaches AbortSignal.timeout.
  test.setTimeout(45_000);
  await captureEvents(page);
  await mockUpstreams(page);
  // Registered last, so it wins over the route mock above. Never fulfilled.
  await page.route('**/api/route**', () => {});
  await page.goto('/en/');
  await waitForApp(page);

  await search(page, 'lausanne gare', 'renens');

  const toast = page.locator('#toast');
  await expect(toast).toHaveClass(/\bon\b/, { timeout: 25_000 });
  await expect(toast).toHaveText(/routing service is not responding/i);
  await expect(page.locator('#search-btn')).toBeEnabled();
  const [ev] = await eventsOfType(page, 'search');
  expect(ev.data).toMatchObject({ status: 'error', code: 'ROUTING_TIMEOUT', step: 'route' });
});

// Same for the geocoder, which only an address typed without picking a
// suggestion reaches.
test('a geocoder that never answers ends on the address-service message', async ({ page }) => {
  // The browser's own timer: no fake clock reaches AbortSignal.timeout.
  test.setTimeout(40_000);
  await captureEvents(page);
  await mockUpstreams(page);
  // Registered last, so it wins over the geocoder mock above. Never fulfilled.
  await page.route('https://nominatim.openstreetmap.org/search**', () => {});
  await page.goto('/en/');
  await waitForApp(page);

  await page.fill('#inp-start', 'lausanne gare');
  await page.keyboard.press('Escape');
  await page.fill('#inp-end', 'renens');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await expect(page.locator('#status')).toHaveClass(/\bon\b/);

  const toast = page.locator('#toast');
  await expect(toast).toHaveClass(/\bon\b/, { timeout: 20_000 });
  await expect(toast).toHaveText(/address service is not responding/i);
  await expect(page.locator('#status')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#search-btn')).toBeEnabled();
  const [ev] = await eventsOfType(page, 'search');
  expect(ev.data).toMatchObject({ status: 'error', code: 'GEOCODE_TIMEOUT', step: 'geocode' });
  expect(ev.data.field).toBeUndefined();
});

// A network that refuses a host, as a corporate filter does: the request gets
// no response at all, and fetch rejects instead of returning a status.
test.describe('a request that never gets an answer', () => {
  test('a refused route reports NETWORK at the route step', async ({ page }) => {
    await captureEvents(page);
    await mockUpstreams(page);
    // Registered last, so it wins over the route mock above.
    await page.route('**/api/route**', route => route.abort('connectionrefused'));
    await page.goto('/en/');
    await waitForApp(page);

    await search(page, 'lausanne gare', 'renens');

    const toast = page.locator('#toast');
    await expect(toast).toHaveClass(/\bon\b/);
    await expect(toast).toHaveText(/can't be reached from this network/i);
    await expect(toast).not.toHaveText(/Failed to fetch/i);
    const [ev] = await eventsOfType(page, 'search');
    expect(ev.data).toMatchObject({ status: 'error', code: 'NETWORK', step: 'route' });
  });

  test('a refused geocoder reports NETWORK at the geocode step', async ({ page }) => {
    await captureEvents(page);
    await mockUpstreams(page);
    await page.route('https://nominatim.openstreetmap.org/search**', route => route.abort('connectionrefused'));
    await page.goto('/en/');
    await waitForApp(page);

    await search(page, 'lausanne gare', 'renens');

    await expect(page.locator('#toast')).toHaveClass(/\bon\b/);
    const [ev] = await eventsOfType(page, 'search');
    expect(ev.data).toMatchObject({ status: 'error', code: 'NETWORK', step: 'geocode' });
  });

  test('refused buildings name the network as the cause of the failed search', async ({ page }) => {
    await captureEvents(page);
    await mockUpstreams(page);
    await page.route('**/api/buildings**', route => route.abort('connectionrefused'));
    // A shared link at midday: a Swiss daytime search whatever the clock says.
    await page.goto(`/en/?from=${LAUSANNE.lat},${LAUSANNE.lng}&to=${RENENS.lat},${RENENS.lng}&dt=2026-07-15T13:00`);

    await expect(page.locator('#results')).toHaveClass(/\bon\b/);
    await expect.poll(() => eventsOfType(page, 'search')).toHaveLength(1);
    const [ev] = await eventsOfType(page, 'search');
    expect(ev.data).toMatchObject({ status: 'failed', source: 'swisstopo', cause: 'network' });
  });
});

test.describe('geolocation', () => {
  // Playwright expects latitude/longitude, not the lat/lng shape used elsewhere.
  test.use({ geolocation: { latitude: LAUSANNE.lat, longitude: LAUSANNE.lng }, permissions: ['geolocation'] });

  test('an unrecognised point is no longer reported as a timeout', async ({ page }) => {
    await captureEvents(page);
    await mockUpstreams(page, { reverseEmpty: true });
    await page.goto('/en/');
    await waitForApp(page);

    await page.click('#geo-start');

    const toast = page.locator('#toast');
    await expect(toast).toHaveClass(/\bon\b/, { timeout: 15_000 });
    // Geolocation worked; Nominatim just has nothing at that point.
    await expect(toast).toHaveText(/Position not recognized/i);
    await expect(toast).not.toHaveText(/Location unavailable/i);

    const [ev] = await eventsOfType(page, 'geo_error');
    expect(ev.data).toMatchObject({ code: 'POSITION_UNKNOWN', source: 'field' });
  });
});
