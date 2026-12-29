import { test, expect } from './fixtures';
import { AxeBuilder } from '@axe-core/playwright';

test.beforeEach(async ({ page }) => {
  await page.goto('/nouveautes/');
});

test('each title links to its own entry, to share it', async ({ page }) => {
  const sections = await page.locator('main section').evaluateAll(els =>
    els.map(el => [`#${el.id}`, el.querySelector('h2 a').getAttribute('href')]));
  expect(sections.length).toBeGreaterThan(0);
  for (const [anchor, href] of sections) expect(href).toBe(anchor);
});

test('every link leads to a page, and to a section that exists', async ({ page }) => {
  const hrefs = await page.locator('.news-links a').evaluateAll(els => [...new Set(els.map(el => el.getAttribute('href')))]);
  for (const href of hrefs) {
    const response = await page.goto(href);
    expect(response.status(), href).toBe(200);
    const { hash } = new URL(page.url());
    if (hash) await expect(page.locator(hash)).toHaveCount(1);
  }
});

test('passes the WCAG rules and fits a 360px screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
