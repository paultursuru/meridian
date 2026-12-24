import { test, expect, transitionsDone } from './fixtures';

// "Faire un tour" in the header's menu: a walk from the user's position back to it.

const HERE = { latitude: 46.5167, longitude: 6.6291 };
const LNG = HERE.longitude, LAT = HERE.latitude;
const MOBILE = { width: 390, height: 844 };

// One block per seed, each in its own direction, all lasting 20 minutes.
const block = (seed) => {
  const [dx, dy] = [[0.005, 0.003], [-0.005, 0.003], [0.005, -0.003], [-0.005, -0.003], [0.003, 0.005]][seed - 1];
  return [[LNG, LAT, 400], [LNG + dx, LAT, 400], [LNG + dx, LAT + dy, 400], [LNG, LAT + dy, 400], [LNG, LAT, 400]];
};

async function mockRoutes(page) {
  const bodies = [];
  await page.route('**/api/route**', (route) => {
    const body = route.request().postDataJSON();
    bodies.push(body);
    const trip = body.options?.round_trip;
    route.fulfill({ json: { features: [{
      geometry: { type: 'LineString', coordinates: trip ? block(trip.seed) : body.coordinates.map(c => [...c, 400]) },
      properties: { summary: { distance: 1600, duration: 1200 } },
    }] } });
  });
  return bodies;
}

const takeLoop = async (page, minutes) => {
  await page.click('#actions-btn');
  await page.click(`#loop-options [data-minutes="${minutes}"]`);
};
const loaded = page => expect(page.locator('#time-scrubber')).toHaveClass(/on/, { timeout: 20_000 });
const isLoop = body => !!body.options?.round_trip;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(MOBILE);
  await page.clock.setFixedTime(new Date('2026-08-15T12:30:00+02:00'));
});

test.describe('with the position allowed', () => {
  test.use({ geolocation: HERE, permissions: ['geolocation'] });

  test('a duration starts a loop from here, one tap after the menu', async ({ page }) => {
    const bodies = await mockRoutes(page);
    await page.goto('/');
    await takeLoop(page, 20);
    await loaded(page);

    expect(bodies).toHaveLength(5);
    expect(bodies.every(isLoop)).toBe(true);
    expect(bodies[0].coordinates).toEqual([[LNG, LAT]]);
    await expect(page.locator('#actions-menu')).toBeHidden();
    await expect(page.locator('#summary-end')).toHaveText('Un tour de 20 min');
    await expect(page).toHaveURL(/[?&]loop=20/);
    // It ends on its start pin.
    await expect(page.locator('.map-pin.start')).toHaveCount(1);
    await expect(page.locator('.map-pin.end')).toHaveCount(0);
    await expect(page.locator('#results')).toHaveClass(/on/);
  });

  test('the whole loop is in view, clear of the drawer', async ({ page }) => {
    await mockRoutes(page);
    await page.goto('/');
    await takeLoop(page, 20);
    await loaded(page);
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
  });

  test('another departure time searches the loop again', async ({ page }) => {
    const bodies = await mockRoutes(page);
    await page.goto('/');
    await takeLoop(page, 10);
    await loaded(page);
    await page.click('#form-summary');
    await page.click('#depart-toggle');
    await page.fill('#inp-time', '16:00');
    await page.click('#depart-confirm');
    await expect(page).toHaveURL(/dt=2026-08-15T16%3A00/);
    expect(bodies).toHaveLength(10);
    expect(bodies.every(isLoop)).toBe(true);
    await expect(page).toHaveURL(/[?&]loop=10/);
  });

  test('Back returns to the empty app', async ({ page }) => {
    await mockRoutes(page);
    await page.goto('/');
    await takeLoop(page, 20);
    await loaded(page);
    await page.goBack();
    await expect(page.locator('#results')).not.toHaveClass(/on/);
    await expect(page.locator('#inp-start')).toHaveValue('');
    await expect(page.locator('#inp-end')).toHaveValue('');
  });

  test('out of the demo, a loop leaves now and not at the demo\'s date', async ({ page }) => {
    await mockRoutes(page);
    await page.goto('/');
    await page.click('#onboarding-btn');
    await loaded(page);
    await takeLoop(page, 20);
    await expect(page).toHaveURL(/dt=2026-08-15T12%3A30.*loop=20/, { timeout: 20_000 });
    await expect(page).not.toHaveURL(/onboarding/);
  });
});

test.describe('without the position', () => {
  // Chromium denies what no permission grants.
  test('it leaves from the start already typed', async ({ page }) => {
    const bodies = await mockRoutes(page);
    await page.route('https://nominatim.openstreetmap.org/search**', route => route.fulfill({
      json: [{ lat: String(LAT), lon: String(LNG), display_name: 'Gare, Lausanne', address: { country_code: 'ch' } }],
    }));
    await page.goto('/');
    await page.fill('#inp-start', 'Gare de Lausanne');
    await page.keyboard.press('Escape');
    await takeLoop(page, 30);
    await loaded(page);
    expect(bodies).toHaveLength(5);
    expect(bodies.every(isLoop)).toBe(true);
    await expect(page).toHaveURL(/[?&]loop=30/);
  });

  test('it asks for a start when there is none', async ({ page }) => {
    const bodies = await mockRoutes(page);
    await page.goto('/');
    await takeLoop(page, 20);
    await expect(page.getByText('Indiquez votre départ, puis relancez le tour.')).toBeVisible();
    await expect(page.locator('#inp-start')).toBeFocused();
    expect(bodies).toHaveLength(0);
  });
});

test('a shared link opens the loop', async ({ page }) => {
  const bodies = await mockRoutes(page);
  await page.goto(`/?from=${LAT},${LNG}&to=${LAT},${LNG}&dt=2026-08-15T12:30&loop=20&r=shady`);
  await loaded(page);
  expect(bodies.every(isLoop)).toBe(true);
  await expect(page.locator('.tab-btn.active')).toHaveAttribute('data-tab', 'shady');
  await expect(page).toHaveURL(/[?&]loop=20/);
});

test('at night, the note speaks of a loop, not of the shortest route', async ({ page }) => {
  await mockRoutes(page);
  await page.goto(`/?from=${LAT},${LNG}&to=${LAT},${LNG}&dt=2026-08-15T23:30&loop=20`);
  await expect(page.locator('#night-note')).toContainText('un tour de la durée demandée', { timeout: 20_000 });
});

test('the menu opens over the form, and Escape closes it', async ({ page }) => {
  await page.goto('/');
  const btn = page.locator('#actions-btn');
  await expect(btn).toHaveAccessibleName('Menu');
  await btn.click();
  const options = page.locator('#loop-options button');
  await expect(options).toHaveText(['10 min, retour ici', '20 min, retour ici', '30 min, retour ici']);
  // Really on top: Playwright's click would fail on a covered button.
  await options.last().click({ trial: true });
  await page.keyboard.press('Escape');
  await expect(page.locator('#actions-menu')).toBeHidden();
  await expect(btn).toBeFocused();
});

for (const lang of ['', 'de/', 'it/', 'rm/', 'en/']) {
  test(`the header fits a 320px and a 380px screen on /${lang}`, async ({ page }) => {
    for (const width of [320, 380]) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(`/${lang}`);
      const { gap, overflow } = await page.evaluate(() => ({
        gap: document.getElementById('lang-btn').getBoundingClientRect().left
          - document.querySelector('#header-logo a').getBoundingClientRect().right,
        overflow: document.documentElement.scrollWidth - innerWidth,
      }));
      expect(gap, `${width}px`).toBeGreaterThanOrEqual(8);
      expect(overflow).toBeLessThanOrEqual(0);
    }
  });
}
