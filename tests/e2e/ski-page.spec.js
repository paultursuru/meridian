import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

// The ski page, French and English: linked to each other only, marked up as it
// reads, accessible, and no wider than a small phone.

async function stubUpstreams(page) {
  await page.route(/nominatim|photon|open-meteo|workers\.dev|stadiamaps|openfreemap/, route => route.abort());
}

// frTypo puts no-break spaces in the visible text only.
const norm = text => text.replace(/[\s\u00a0\u202f]+/g, ' ').trim();

const RESORTS = ['Leysin', 'Les Mosses', 'Villars-Gryon', 'Les Diablerets', 'Glacier 3000'];

test('/ski/ contracts the article of the plural resort names', async ({ page }) => {
  await stubUpstreams(page);
  await page.goto('/ski/');
  const text = norm(await page.locator('main').textContent());
  expect(text).not.toMatch(/(^|\s)(à|de) Les /);
  expect(text).toContain('en hiver aux Mosses');
  expect(text).toContain('site officiel des Diablerets');
});

for (const path of ['/ski/', '/en/ski/']) {
  test.describe(path, () => {
    test.beforeEach(async ({ page }) => {
      await stubUpstreams(page);
      await page.goto(path);
    });

    test('has one block per resort, in geographic order', async ({ page }) => {
      expect(await page.locator('main section[id] > h2').allTextContents()).toEqual(RESORTS);
    });

    test('offers French and English, nothing else', async ({ page }) => {
      expect(await page.locator('.content-lang a').allTextContents()).toEqual(['FR', 'EN']);
      const alternates = await page.locator('head link[rel="alternate"][hreflang]').evaluateAll(
        els => els.map(el => [el.getAttribute('hreflang'), el.getAttribute('href')]));
      expect(alternates).toEqual([
        ['fr', 'https://meridian-way.ch/ski/'],
        ['en', 'https://meridian-way.ch/en/ski/'],
        ['x-default', 'https://meridian-way.ch/ski/'],
      ]);
    });

    test('marks up the questions and answers it shows', async ({ page }) => {
      const graph = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'];
      const shown = new Map((await page.locator('.faq h3').evaluateAll(headings =>
        headings.map(h => [h.textContent, h.nextElementSibling?.textContent ?? ''])))
        .map(([q, a]) => [norm(q), norm(a)]));
      const questions = graph.find(node => node['@type'] === 'FAQPage').mainEntity;
      expect(questions).toHaveLength(shown.size);
      for (const { name: q, acceptedAnswer } of questions) {
        expect(shown.get(norm(q)), q).toBe(norm(acceptedAnswer.text));
      }
    });

    test('passes the WCAG rules and fits a 360px screen', async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 780 });
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  });
}
