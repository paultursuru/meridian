import { test, expect } from './fixtures';

// What a search result shows of each app page: a title that says what the
// app does, with the name at the end, and one h1 that says the same. The
// wordmark is a link, not a heading.

const PATHS = ['/', '/de/', '/it/', '/rm/', '/en/'];

for (const path of PATHS) {
  test(`${path} has one h1 saying what the app does, and the title adds the name`, async ({ page }) => {
    await page.goto(path);

    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveCount(1);
    const heading = await h1.textContent();
    expect(heading).not.toContain('MeridianWay');

    const title = await page.title();
    expect(title).toMatch(/ ?: MeridianWay$/);
    expect(title.replace(/ ?: MeridianWay$/, '')).toBe(heading);

    // Out of #header, which the .md copies drop.
    await expect(page.locator('#header h1')).toHaveCount(0);
  });
}
