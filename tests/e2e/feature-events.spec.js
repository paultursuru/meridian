import { test, expect } from './fixtures';

// What the loop, the stop and the meeting send to Umami.

const A = { lat: 46.5200, lng: 6.6300 };
const B = { lat: 46.5200, lng: 6.6440 };
const STOP = { lat: 46.5240, lng: 6.6370 };
const TRIP = `/?from=${A.lat},${A.lng}&fromq=Gare&to=${B.lat},${B.lng}&toq=Ouchy&dt=2026-07-28T14:00`;
const M = 1 / 111000;
// South of the direct street, along most of it: the way through the stop is sunnier.
const block = {
  verts: [[6.6310, -40], [6.6430, -40], [6.6430, -4], [6.6310, -4]].map(([lng, m]) => ({ lat: A.lat + m * M, lng })),
  centroid: { lat: A.lat - 22 * M, lng: 6.6370 }, radius: 470, height: 60, hasHeight: true,
};

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__events = [];
    window.umami = { track: (name, props) => window.__events.push({ name, ...props }) };
  });
  await page.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({
    json: { display_name: 'Lausanne, Suisse', address: { road: 'Rue du Petit-Chêne', city: 'Lausanne', country_code: 'ch' } },
  }));
  await page.route('**/api/buildings**', route => route.fulfill({ json: [block] }));
  await page.route('**/api/route**', (route) => {
    const { coordinates: [from, to], options } = route.request().postDataJSON();
    const [dx, dy] = [[0.005, 0.003], [-0.005, 0.003], [0.005, -0.003], [-0.005, -0.003], [0.003, 0.005]][(options?.round_trip?.seed ?? 1) - 1];
    const [x, y] = from;
    const coordinates = to
      ? Array.from({ length: 21 }, (_, i) => [x + (to[0] - x) * i / 20, y + (to[1] - y) * i / 20, 400])
      : [[x, y, 400], [x + dx, y, 400], [x + dx, y + dy, 400], [x, y + dy, 400], [x, y, 400]];
    return route.fulfill({ json: { features: [{ geometry: { type: 'LineString', coordinates }, properties: { summary: { distance: 1600, duration: 1200 } } }] } });
  });
});

const shown = async (page, name) => {
  const events = () => page.evaluate(n => window.__events.filter(e => e.name === n && e.stage === 'shown'), name);
  await expect.poll(async () => (await events()).length, { timeout: 20_000 }).toBe(1);
  return (await events())[0];
};
const searched = page => expect.poll(() => page.evaluate(() => window.__events.filter(e => e.name === 'search').length), { timeout: 20_000 }).toBe(1);

test('a loop tells the minutes asked for and what came of it', async ({ page }) => {
  await page.goto(`${TRIP.replace(`to=${B.lat},${B.lng}&toq=Ouchy`, `to=${A.lat},${A.lng}&toq=Gare`)}&loop=20`);
  const event = await shown(page, 'loop');
  expect(event).toMatchObject({ minutes: 20, walk: 20, sun: expect.any(Number), shade: expect.any(Number) });
  expect(event.loops).toBeGreaterThan(1);
});

test('a stop tells the sun it wins over the trip without it', async ({ page }) => {
  await page.goto(TRIP);
  await searched(page);
  await page.click('#form-summary');
  await page.click('#add-via');
  await page.route('https://nominatim.openstreetmap.org/search**', route => route.fulfill({
    json: [{ lat: String(STOP.lat), lon: String(STOP.lng), display_name: 'Parc', address: { country_code: 'ch' } }],
  }));
  await page.fill('#inp-via', 'Parc');
  await page.press('#inp-via', 'Enter');
  const event = await shown(page, 'via');
  expect(event.sun_gain).toBeGreaterThan(20);
  expect(event.shade_gain).toBeLessThan(-20);
});

test('a link that opens with a stop has nothing to compare it with', async ({ page }) => {
  await page.goto(`${TRIP}&via=${STOP.lat},${STOP.lng}&viaq=Parc`);
  const event = await shown(page, 'via');
  expect(event.sun).toEqual(expect.any(Number));
  expect(event).not.toHaveProperty('sun_gain');
});

test('a meeting tells the sun at the spot and the gap between the two walks', async ({ page }) => {
  await page.goto(TRIP);
  await searched(page);
  await page.click('#actions-btn');
  await page.click('[data-mode="meet"]');
  const event = await shown(page, 'meet');
  expect(event).toMatchObject({ gap: expect.any(Number), sun: expect.any(Number), shade: expect.any(Number) });
  expect(await page.evaluate(() => window.__events.filter(e => e.name === 'meet').map(e => e.stage))).toEqual(['clicked', 'shown']);
});

test('at night, no sun figures', async ({ page }) => {
  await page.goto(`${TRIP.replace('T14:00', 'T23:30')}&meet=1`);
  const event = await shown(page, 'meet');
  expect(event.night).toBe(true);
  expect(event).not.toHaveProperty('sun');
});
