import { test as base, expect } from '@playwright/test';

// Specs importing `test` from here reach no upstream. The defaults below answer
// with valid, empty data; a spec that needs more calls page.route(), which wins
// over these context routes.

// If no raster tile loads, the app pulls in the vector basemap.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64');

async function mockUpstreams(context) {
  // First, so that every route below wins over it: Umami, Sentry, OpenFreeMap
  // and any upstream added later.
  await context.route(
    url => url.protocol.startsWith('http') && url.hostname !== 'localhost',
    route => route.abort());

  // An empty style has no sources, so no buildings come out of the basemap and
  // the app asks the Workers for them.
  await context.route('https://tiles.stadiamaps.com/styles/**', route => route.fulfill({
    json: { version: 8, sources: {}, layers: [] },
  }));
  await context.route('https://tiles.stadiamaps.com/tiles/**', route => route.fulfill({
    body: PNG, contentType: 'image/png',
  }));

  await context.route('https://nominatim.openstreetmap.org/search**', route => route.fulfill({ json: [] }));
  await context.route('https://nominatim.openstreetmap.org/reverse**', route => route.fulfill({
    json: { display_name: 'Lausanne', address: { country_code: 'ch' } },
  }));
  await context.route('https://photon.komoot.io/**', route => route.fulfill({ json: { features: [] } }));
  await context.route('https://api.open-meteo.com/**', route => route.fulfill({
    json: { hourly: { time: [], cloud_cover: [], temperature_2m: [] } },
  }));

  // The Workers, which the browser sees as same-origin paths. No default route
  // to draw: a spec that searches brings its own geometry.
  await context.route('**/api/route**', route => route.abort());
  await context.route('**/api/buildings**', route => route.fulfill({ json: [] }));
  await context.route('**/api/overpass**', route => route.fulfill({ json: { elements: [] } }));
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await mockUpstreams(context);
    await use(context);
  },
});

// Resolves once every transition on the page has ended: the drawer's 0.32s slide,
// the intro fading out, the map's zoom. Endless animations don't count.
export const transitionsDone = page => page.waitForFunction(() => document.getAnimations()
  .every(a => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity));

export { expect };
