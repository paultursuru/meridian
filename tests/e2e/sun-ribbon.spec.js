import { test, expect, transitionsDone } from './fixtures';
import { AxeBuilder } from '@axe-core/playwright';

// The day's sun painted along the scrubber. A street runs due north with one
// long wall to the east: in the shade until about 13:35, in the sun after. The
// detour runs clear of the wall.

const LAT = [46.5200, 46.5290];
const STREET = 6.6300;
const DAY = '2026-08-13';
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const range = page => page.locator('#scrubber-range');
const ribbon = page => range(page).evaluate(el => el.style.getPropertyValue('--ribbon'));
const painted = page => expect.poll(() => ribbon(page), { timeout: 15_000 }).toContain('linear-gradient');

const near = STREET + 0.00004, far = STREET + 0.0002;
const WALL = {
  centroid: { lat: 46.5245, lng: (near + far) / 2 }, height: 25, radius: 620, hasHeight: true,
  verts: [[46.519, near], [46.530, near], [46.530, far], [46.519, far], [46.519, near]].map(([lat, lng]) => ({ lat, lng })),
};

const street = (lng, duration) => ({
  geometry: { type: 'LineString', coordinates: Array.from({ length: 10 }, (_, i) => [
    i === 0 || i === 9 ? STREET : lng, LAT[0] + (LAT[1] - LAT[0]) * i / 9, 400]) },
  properties: { summary: { distance: 1000, duration } },
});

async function search(page, { now = '12:50', dt = now, cloud = 10, detour = false, buildings, veg, viewport = { width: 390, height: 844 } } = {}) {
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date(`${DAY}T${now}:00+02:00`));
  await page.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({
    json: { display_name: 'Lausanne, Suisse', address: { country_code: 'ch' } },
  }));
  await page.route('**/api/route**', route => route.fulfill({
    json: { features: [street(STREET, 1200), ...(detour ? [street(STREET - 0.003, 1300)] : [])] },
  }));
  await page.route('**/api/buildings**', buildings ?? (route => route.fulfill({ json: [WALL] })));
  if (veg) await page.route('**/api/overpass**', veg);
  const hours = Array.from({ length: 24 }, (_, h) => Date.parse(`${DAY}T00:00:00Z`) / 1000 + h * 3600);
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({
    json: { hourly: { time: hours, cloud_cover: hours.map(() => cloud), temperature_2m: hours.map(() => 15) } },
  }));
  await page.goto(`/?from=${LAT[0]},${STREET}&to=${LAT[1]},${STREET}&dt=${DAY}T${dt}`);
  await expect(page.locator('#time-scrubber')).toHaveClass(/on/, { timeout: 20_000 });
}

const scrubTo = (page, minutes) => range(page).evaluate((el, m) => {
  el.value = String(m);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, minutes);

// The sun the ribbon shows at a round quarter, read back from its colour: blue
// goes from 255 in the shade to 109 in the sun.
async function ribbonSun(page, minutes) {
  const { min, max } = await range(page).evaluate(el => ({ min: Number(el.min), max: Number(el.max) }));
  const frac = ((minutes - min) / (max - min)).toFixed(4);
  const stop = (await ribbon(page)).match(new RegExp(`rgb\\(\\d+, ?\\d+, ?(\\d+)\\) calc\\([^r]*\\* ${frac}\\)`));
  return (255 - Number(stop[1])) / 146 * 100;
}

test('each hour has the share the panel gives once there', async ({ page }) => {
  await search(page);
  await painted(page);
  const seen = [];
  for (const minutes of [9 * 60, 13 * 60 + 30, 16 * 60]) {
    await scrubTo(page, minutes);
    const panel = parseInt(await page.locator('.tab-pane.active .ratio-sun-num strong').textContent());
    const shown = await ribbonSun(page, minutes);
    expect(Math.abs(shown - panel)).toBeLessThanOrEqual(1);
    seen.push(panel);
  }
  // Morning in the wall's shade, afternoon in the sun.
  expect(seen[2] - seen[0]).toBeGreaterThan(50);
});

test('follows the tab', async ({ page }) => {
  await search(page, { detour: true });
  await painted(page);
  await page.click('#tab-btn-sunny');
  const sunny = await ribbonSun(page, 9 * 60);
  await page.click('#tab-btn-shady');
  expect(sunny - await ribbonSun(page, 9 * 60)).toBeGreaterThan(50);
});

test('there under an overcast sky and for a departure already past', async ({ page }) => {
  await search(page, { now: '18:00', dt: '12:50', cloud: 85 });
  await painted(page);
  await expect(page.locator('#depart-advice-go')).toBeHidden();
});

test('plain until the trees are in', async ({ page }) => {
  let answer;
  const held = new Promise(resolve => { answer = resolve; });
  await search(page, { veg: async route => { await held; await route.fulfill({ json: { elements: [] } }); } });
  expect(await ribbon(page)).toBe('');
  answer();
  await painted(page);
});

test('plain when the buildings are missing', async ({ page }) => {
  await search(page, { buildings: route => route.fulfill({ status: 500, body: '' }) });
  await expect(page.locator('#results')).toHaveClass(/data-failed/, { timeout: 20_000 });
  await page.waitForTimeout(1500);
  expect(await ribbon(page)).toBe('');
});

for (const viewport of [{ width: 320, height: 640 }, { width: 1280, height: 800 }]) {
  test(`big enough to grab, and within the WCAG rules (${viewport.width})`, async ({ page }) => {
    await search(page, { viewport });
    await painted(page);
    await transitionsDone(page);
    expect((await range(page).boundingBox()).height).toBeGreaterThanOrEqual(24);
    const { violations, incomplete } = await new AxeBuilder({ page }).include('#time-scrubber').withTags(WCAG_TAGS).analyze();
    expect(violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
    expect(incomplete.filter(r => r.error)).toEqual([]);
  });
}
