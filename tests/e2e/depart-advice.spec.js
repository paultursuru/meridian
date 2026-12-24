import { test, expect, transitionsDone } from './fixtures';
import { AxeBuilder } from '@axe-core/playwright';

// The line over the scrubber that says when to leave. A street runs due north
// with one long wall beside it: to the east it shades the street until the sun
// passes south (about 13:35 in August), to the west it does from then on.

const LAT = [46.5200, 46.5290];
const STREET = 6.6300;
const DAY = '2026-08-13';
const MOBILE = { width: 390, height: 844 };
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const go = page => page.locator('#depart-advice-go');
const text = page => page.locator('#depart-advice-text');

function wall(side) {
  const near = STREET + side * 0.00004, far = STREET + side * 0.0002;
  const [s, n] = [LAT[0] - 0.001, LAT[1] + 0.001];
  return {
    centroid: { lat: (s + n) / 2, lng: (near + far) / 2 }, height: 25, radius: 620, hasHeight: true,
    verts: [[s, near], [n, near], [n, far], [s, far], [s, near]].map(([lat, lng]) => ({ lat, lng })),
  };
}

const street = (lng, duration) => ({
  geometry: { type: 'LineString', coordinates: Array.from({ length: 10 }, (_, i) => [
    // The two ends are shared; an open detour runs well west of the wall.
    i === 0 || i === 9 ? STREET : lng, LAT[0] + (LAT[1] - LAT[0]) * i / 9, 400]) },
  properties: { summary: { distance: 1000, duration } },
});

async function search(page, { now, day = DAY, noWeather = false, dt = now, side, cloud = 10, temp = 15, detour = false, veg = null, viewport = MOBILE, extra = '' }) {
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date(`${DAY}T${now}:00+02:00`));
  await page.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({
    json: { display_name: 'Lausanne, Suisse', address: { country_code: 'ch' } },
  }));
  await page.route('**/api/route**', route => route.fulfill({
    json: { features: [street(STREET, 1200), ...(detour ? [street(STREET - 0.003, 1300)] : [])] },
  }));
  await page.route('**/api/buildings**', route => route.fulfill({ json: [wall(side)] }));
  if (veg) await page.route('**/api/overpass**', veg);
  const hours = Array.from({ length: 24 }, (_, h) => Date.parse(`${DAY}T00:00:00Z`) / 1000 + h * 3600);
  await page.route('https://api.open-meteo.com/**', route => noWeather ? route.abort() : route.fulfill({
    json: { hourly: { time: hours, cloud_cover: hours.map(() => cloud), temperature_2m: hours.map(() => temp) } },
  }));
  await page.goto(`/?from=${LAT[0]},${STREET}&to=${LAT[1]},${STREET}&dt=${day}T${dt}${extra}`);
  await expect(page.locator('#time-scrubber')).toHaveClass(/on/, { timeout: 20_000 });
}

// The advice is the last thing to land: silence is read once the search is
// over, which only the trees' answer and the scoring after it still delay.
async function expectSilence(page) {
  await page.waitForTimeout(1500);
  await expect(go(page)).toBeHidden();
  await expect(text(page)).toBeHidden();
}

test('a better departure within the hour, one tap away', async ({ page }) => {
  await search(page, { now: '12:50', side: 1 });
  await expect(go(page)).toHaveText(/^Départ à 13:\d\d : \d+ min de soleil en plus$/);
  await expect(page.getByRole('status').filter({ has: go(page) })).toHaveText(/Départ à/);
  const time = (await go(page).textContent()).match(/13:\d\d/)[0];

  await go(page).click();
  await expect(page.locator('#scrubber-time')).toHaveText(time);
  await expect.poll(() => page.url()).toContain(`T${encodeURIComponent(time)}`);

  // There, it has nothing left to say. Moved away again, it comes back.
  await expect(go(page)).toBeHidden();
  await expect(page.locator('#scrubber-range')).toBeFocused();
  await page.locator('#scrubber-range').evaluate(el => {
    el.value = String(10 * 60);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(go(page)).toBeVisible();
});

test('further off, the best stretch before sunset', async ({ page }) => {
  await search(page, { now: '09:00', side: 1 });
  await expect(go(page)).toHaveText(/^Meilleur créneau, 1\d:\d\d-\d\d:\d\d : \d+ min de soleil en plus$/);
});

test('leave now when the sun is about to go, as plain text', async ({ page }) => {
  await search(page, { now: '12:50', side: -1 });
  await expect(text(page)).toHaveText(/^Partez maintenant : \d+ min de soleil en moins dans une heure$/);
  await expect(go(page)).toBeHidden();
});

test('silent under an overcast sky', async ({ page }) => {
  await search(page, { now: '12:50', side: 1, cloud: 85 });
  await expectSilence(page);
});

test('silent when today\'s forecast is missing', async ({ page }) => {
  await search(page, { now: '12:50', side: 1, noWeather: true });
  await expectSilence(page);
});

test('beyond the forecast, the sun alone decides', async ({ page }) => {
  await search(page, { now: '12:50', day: '2026-10-07', side: 1 });
  await expect(go(page)).toHaveText(/min de soleil en plus$/);
});

test('silent for a departure already past', async ({ page }) => {
  await search(page, { now: '18:00', dt: '12:50', side: 1 });
  await expectSilence(page);
});

test('follows the tab: shade is coming for one, the other has its sun', async ({ page }) => {
  await search(page, { now: '12:50', side: -1, detour: true, extra: '&r=shady' });
  await expect(go(page)).toHaveText(/min de soleil en moins$/);
  await page.click('#tab-btn-sunny');
  await expect(go(page)).toBeHidden();
  await page.click('#tab-btn-shady');
  await expect(go(page)).toBeVisible();
});

test('one route on a hot day: the advice is after shade', async ({ page }) => {
  await search(page, { now: '12:50', side: -1, temp: 31 });
  await expect(go(page)).toHaveText(/min de soleil en moins$/);
});

test('the routes do not wait for it, and a scrub meanwhile does not change it', async ({ page }) => {
  let answer;
  const held = new Promise(resolve => { answer = resolve; });
  await search(page, { now: '12:50', side: 1, veg: async route => { await held; await route.fulfill({ json: { elements: [] } }); } });
  await expect(page.locator('#results')).toHaveClass(/on/);
  await expect(go(page)).toBeHidden();
  await page.locator('#scrubber-range').evaluate(el => {
    el.value = String(17 * 60);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  answer();
  await expect(go(page)).toHaveText(/^Départ à 13:\d\d/);
  await expect(page.locator('#scrubber-time')).toHaveText('17:00');
});

for (const viewport of [{ width: 320, height: 640 }, MOBILE, { width: 1280, height: 800 }]) {
  test(`clear of the drawer and the badges, and within the WCAG rules (${viewport.width})`, async ({ page }) => {
    await search(page, { now: '12:50', side: 1, viewport });
    await expect(go(page)).toBeVisible();
    // Dusk brings the low sun badge onto the same row.
    await page.locator('#scrubber-range').evaluate(el => {
      el.value = String(20 * 60 + 30);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await transitionsDone(page);
    const advice = await go(page).boundingBox();
    if (viewport.width < 900) {
      const badge = await page.locator('#badge-grazing').boundingBox();
      expect(advice.x + advice.width).toBeLessThanOrEqual(badge.x);
      const time = await page.locator('#time-scrubber').boundingBox();
      expect(advice.y + advice.height).toBeLessThanOrEqual(time.y);
    } else {
      // Scrolled to its end, the panel's last line stops above the scrubber.
      await page.locator('#results').evaluate(el => { el.scrollTop = el.scrollHeight; });
      const note = await page.locator('#quality-note').boundingBox();
      const time = await page.locator('#time-scrubber').boundingBox();
      expect(note.y + note.height).toBeLessThanOrEqual(time.y);
    }
    const { violations } = await new AxeBuilder({ page }).include('#time-scrubber').withTags(WCAG_TAGS).analyze();
    expect(violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
  });
}
