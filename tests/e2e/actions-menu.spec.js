import { test, expect, transitionsDone } from './fixtures';

// The header's menu picks the form on screen: a trip, a stroll or a meeting.
// Then the stroll's own: a start, and a walk back to it per duration.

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

const choose = async (page, mode) => {
  await page.click('#actions-btn');
  await page.click(`#actions-menu [data-mode="${mode}"]`);
};
const walk = (page, minutes) => page.click(`#loop-options [data-minutes="${minutes}"]`);
const takeLoop = async (page, minutes) => {
  await choose(page, 'loop');
  await walk(page, minutes);
};
// Nominatim and Photon, for typed places.
const mockPlaces = async (page) => {
  await page.route('https://nominatim.openstreetmap.org/search**', route => route.fulfill({
    json: [{ lat: String(LAT), lon: String(LNG), display_name: 'Gare, Lausanne', address: { country_code: 'ch' } }],
  }));
  await page.route('https://photon.komoot.io/**', route => route.fulfill({ json: { features: [{
    geometry: { type: 'Point', coordinates: [6.6300, 46.5210] },
    properties: { name: 'Flon', city: 'Lausanne', countrycode: 'CH', country: 'Suisse' },
  }] } }));
};
const LOOP_LINK = `/?from=${LAT},${LNG}&fromq=Gare&to=${LAT},${LNG}&toq=Gare&dt=2026-08-15T12:30&loop=20`;
const TRIP_LINK = `/?from=${LAT},${LNG}&fromq=Gare&to=46.5250,6.6400&toq=Ouchy&dt=2026-08-15T12:30`;
const loaded = page => expect(page.locator('#time-scrubber')).toHaveClass(/on/, { timeout: 20_000 });
const isLoop = body => !!body.options?.round_trip;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(MOBILE);
  await page.clock.setFixedTime(new Date('2026-08-15T12:30:00+02:00'));
});

test.describe('with the position allowed', () => {
  test.use({ geolocation: HERE, permissions: ['geolocation'] });

  test('a duration starts a loop from here', async ({ page }) => {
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

  test('the form opens on the position, and the loop leaves from there', async ({ page }) => {
    const bodies = await mockRoutes(page);
    await page.goto('/');
    await choose(page, 'loop');
    await expect(page.locator('#inp-start')).toHaveValue('Lausanne');
    await expect(page.locator('.map-pin.start')).toHaveCount(1);
    expect(bodies).toHaveLength(0);
    await walk(page, 10);
    await loaded(page);
    expect(bodies[0].coordinates).toEqual([[LNG, LAT]]);
  });

  test('a start already typed stays', async ({ page }) => {
    await mockRoutes(page);
    await mockPlaces(page);
    await page.goto('/');
    await page.fill('#inp-start', 'Gare de Lausanne');
    await page.keyboard.press('Escape');
    await choose(page, 'loop');
    await walk(page, 10);
    await loaded(page);
    await expect(page.locator('#summary-start')).toHaveText('Gare de Lausanne');
  });

  test('a position that comes late does not fill another form', async ({ page }) => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await page.route('https://nominatim.openstreetmap.org/reverse**', async (route) => { await gate; return route.fallback(); });
    await page.goto('/');
    const asked = page.waitForRequest('https://nominatim.openstreetmap.org/reverse**');
    await choose(page, 'loop');
    await asked;
    await choose(page, 'route');
    const answered = page.waitForResponse('https://nominatim.openstreetmap.org/reverse**');
    release();
    await answered;
    await page.waitForTimeout(100);
    await expect(page.locator('#inp-start')).toHaveValue('');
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
    await mockPlaces(page);
    await page.goto('/');
    await choose(page, 'loop');
    // Enter in the field: how long is still to be said.
    await page.fill('#inp-start', 'Gare de Lausanne');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await expect(page.locator('#loop-options button').first()).toBeFocused();
    expect(bodies).toHaveLength(0);
    await walk(page, 30);
    await loaded(page);
    expect(bodies).toHaveLength(5);
    expect(bodies.every(isLoop)).toBe(true);
    await expect(page).toHaveURL(/[?&]loop=30/);
  });

  test('opening the form asks the browser for nothing', async ({ page }) => {
    await page.addInitScript(() => {
      window.__asked = 0;
      navigator.geolocation.getCurrentPosition = () => { window.__asked++; };
    });
    await page.goto('/');
    await choose(page, 'loop');
    await expect(page.locator('#search-panel')).toBeFocused();
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__asked)).toBe(0);
  });

  test('a location prompt left unanswered does not hold the durations', async ({ page }) => {
    await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = () => {}; });
    const bodies = await mockRoutes(page);
    await mockPlaces(page);
    await page.goto('/');
    await choose(page, 'loop');
    await walk(page, 10);
    await expect(page.locator('#status')).toContainText('Localisation');
    await page.fill('#inp-start', 'Gare de Lausanne');
    await page.keyboard.press('Escape');
    await walk(page, 20);
    await loaded(page);
    await expect(page).toHaveURL(/loop=20/);
    expect(bodies).toHaveLength(5);
  });

  test('leaving the form while the browser is locating clears the message', async ({ page }) => {
    await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = () => {}; });
    await page.goto('/');
    await choose(page, 'loop');
    await walk(page, 10);
    await expect(page.locator('#status')).toContainText('Localisation');
    await choose(page, 'route');
    await expect(page.locator('#status')).not.toContainText('Localisation');
  });

  test('half a start typed while the browser is locating is not searched', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (ok) => {
        window.__locate = () => ok({ coords: { latitude: 46.5167, longitude: 6.6291 } });
      };
    });
    const bodies = await mockRoutes(page);
    await mockPlaces(page);
    await page.goto('/');
    await choose(page, 'loop');
    await walk(page, 10);
    await page.fill('#inp-start', 'Gare de L');
    await page.evaluate(() => window.__locate());
    await expect(page.locator('#status')).not.toContainText('Localisation');
    await page.waitForTimeout(200);
    expect(bodies).toHaveLength(0);
    await expect(page.locator('#inp-start')).toHaveValue('Gare de L');
  });

  test('the installed app\'s last known position is no start for a stroll', async ({ page }) => {
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = q => (q.includes('standalone') ? { matches: true, addEventListener() {}, removeEventListener() {} } : real(q));
      localStorage.setItem('mw_last_position', JSON.stringify({ lat: 47.37, lng: 8.54 }));
    });
    await page.goto('/');
    await expect(page.locator('#inp-start')).toHaveValue('Lausanne', { timeout: 20_000 });
    await choose(page, 'loop');
    await expect(page.locator('#inp-start')).toHaveValue('');
    await expect(page.locator('#map .map-pin')).toHaveCount(0);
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

test('the night button takes the loop to the sunrise', async ({ page }) => {
  const bodies = await mockRoutes(page);
  await page.goto(LOOP_LINK.replace('T12:30', 'T23:30'));
  await expect(page.locator('#night-sunrise-btn')).toBeVisible({ timeout: 20_000 });
  bodies.length = 0;
  await page.click('#night-sunrise-btn');
  await expect(page).toHaveURL(/dt=2026-08-16T06.*loop=20/, { timeout: 20_000 });
  expect(bodies.every(isLoop)).toBe(true);
});

test('the summary of a loop opens the stroll\'s form, for another duration', async ({ page }) => {
  await mockRoutes(page);
  await page.goto(LOOP_LINK);
  await loaded(page);
  await expect(page.locator('#loop-options')).toBeHidden();
  await page.click('#form-summary');
  await expect(page.locator('#loop-options')).toBeVisible();
  for (const id of ['#inp-end', '#search-btn', '#swap-btn', '#add-via']) await expect(page.locator(id)).toBeHidden();
  await walk(page, 30);
  await expect(page).toHaveURL(/loop=30/, { timeout: 20_000 });
});

test('a corrected start keeps the stroll\'s form, with a single pin', async ({ page }) => {
  const bodies = await mockRoutes(page);
  await mockPlaces(page);
  await page.goto(LOOP_LINK);
  await loaded(page);
  await page.click('#form-summary');
  await page.fill('#inp-start', 'Flon');
  await page.locator('.ac-dropdown:visible .ac-item').first().click();
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#loop-options')).toBeVisible();
  await expect(page.locator('#map .map-pin')).toHaveCount(1);
  bodies.length = 0;
  await walk(page, 10);
  await loaded(page);
  expect(bodies[0].coordinates).toEqual([[6.63, 46.521]]);
});

test('a loop that fails leaves the one on screen, and its form', async ({ page }) => {
  await mockRoutes(page);
  await page.goto(LOOP_LINK);
  await loaded(page);
  await page.route('**/api/route**', route => route.fulfill({ status: 404, json: {} }));
  await page.click('#form-summary');
  await walk(page, 30);
  await expect(page.getByText('Impossible de calculer un itinéraire')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#results')).toHaveClass(/\bon\b/);
  await expect(page.locator('#loop-options')).toBeVisible();
  await expect(page).toHaveURL(/loop=20/);
});

test('the map offers a stroll no end', async ({ page }) => {
  await page.goto('/');
  await choose(page, 'loop');
  await expect(page.locator('#app-description')).toBeHidden();
  await expect(page.locator('#map-splash')).toHaveClass(/hidden/, { timeout: 20_000 });
  await page.waitForTimeout(300);
  await page.mouse.click(200, 500);
  await expect(page.locator('.pick-btn')).toHaveText(['Départ ici']);
});

test('from a trip on screen, the stroll keeps the start, then the trip asks for its end', async ({ page }) => {
  await mockRoutes(page);
  await page.goto(TRIP_LINK);
  await loaded(page);
  await choose(page, 'loop');
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#form-summary')).toBeHidden();
  await expect(page.locator('#loop-options')).toBeVisible();
  await expect(page.locator('#inp-start')).toHaveValue('Gare');
  await expect(page.locator('#map .map-pin')).toHaveCount(1);
  await expect(page).toHaveURL(/\/$/);

  await walk(page, 20);
  await loaded(page);
  await choose(page, 'route');
  await expect(page.locator('#loop-options')).toBeHidden();
  await expect(page.locator('#inp-start')).toHaveValue('Gare');
  await expect(page.locator('#inp-end')).toHaveValue('');
  await expect(page.locator('#search-btn')).toBeEnabled();
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
});

test('chosen while a first search runs, the stroll\'s form drops it', async ({ page }) => {
  await mockRoutes(page);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/route**', async (route) => { await gate; return route.fallback(); });
  const asked = page.waitForRequest('**/api/route**');
  await page.goto(TRIP_LINK);
  await asked;
  await choose(page, 'loop');
  release();
  await expect(page.locator('#loop-options button').first()).toBeEnabled();
  await page.waitForTimeout(300);
  await expect(page.locator('#results')).not.toHaveClass(/\bon\b/);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#inp-start')).toHaveValue('Gare');
});

test('from a meeting, the trip between the same places is searched', async ({ page }) => {
  await mockRoutes(page);
  await page.goto(`${TRIP_LINK}&meet=1`);
  await loaded(page);
  await choose(page, 'route');
  await expect(page).not.toHaveURL(/meet=/, { timeout: 20_000 });
  await expect(page.locator('#summary-end')).toHaveText('Ouchy');
});

test('the form already on screen, chosen again, only unfolds', async ({ page }) => {
  const bodies = await mockRoutes(page);
  await page.goto(TRIP_LINK);
  await loaded(page);
  bodies.length = 0;
  await choose(page, 'route');
  await expect(page.locator('#inp-end')).toHaveValue('Ouchy');
  await expect(page.locator('#inp-end')).toBeVisible();
  await expect(page.locator('#results')).toHaveClass(/\bon\b/);
  expect(bodies).toHaveLength(0);
});

test('the menu opens over the form, tells the form on screen, and Escape closes it', async ({ page }) => {
  await page.goto('/');
  const btn = page.locator('#actions-btn');
  await expect(btn).toHaveAccessibleName('Menu');
  await btn.click();
  const options = page.locator('#actions-menu button');
  await expect(options).toHaveText(['Chercher un itinéraire', 'Faire un tour', 'Se retrouver à mi-chemin']);
  await expect(page.locator('#actions-menu [aria-current]')).toHaveText('Chercher un itinéraire');
  // Really on top: Playwright's click would fail on a covered button.
  await options.last().click({ trial: true });
  await page.keyboard.press('Escape');
  await expect(page.locator('#actions-menu')).toBeHidden();
  await expect(btn).toBeFocused();

  await choose(page, 'loop');
  await btn.click();
  await expect(page.locator('#actions-menu [aria-current]')).toHaveText('Faire un tour');
});

for (const lang of ['', 'de/', 'it/', 'rm/', 'en/']) {
  test(`the stroll's form fits every width on /${lang}`, async ({ page }) => {
    for (const width of [320, 390, 700, 1280]) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(`/${lang}`);
      await choose(page, 'loop');
      const { boxes, overflow } = await page.evaluate(() => ({
        boxes: [...document.querySelectorAll('#loop-options button')].map(b => ({ ...b.getBoundingClientRect().toJSON(), clipped: b.scrollWidth > b.clientWidth })),
        overflow: document.documentElement.scrollWidth - innerWidth,
      }));
      expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
      for (const box of boxes) {
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.clipped).toBe(false);
        expect(box.height).toBeGreaterThanOrEqual(width <= 600 ? 44 : 24);
      }
    }
  });
}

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
