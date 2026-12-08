import { describe, it, expect } from 'vitest';
import { stations, faq, DAY_LENGTH, type Text } from '../src/data/ski/stations';

const both = (text: Text) => {
  expect(text.fr.trim()).not.toBe('');
  expect(text.en.trim()).not.toBe('');
};
const withinTheDay = (minutes: number) => {
  expect(minutes).toBeGreaterThanOrEqual(0);
  expect(minutes).toBeLessThanOrEqual(DAY_LENGTH);
};

describe('ski page data', () => {
  it.each(stations.map(s => [s.name, s] as const))('%s has both languages and plausible durations', (_, s) => {
    withinTheDay(s.pisteWinter);
    s.paragraphs.forEach(both);
    if (s.train) both(s.train);
    for (const point of s.points) {
      both(point.name);
      withinTheDay(point.winter);
      // No sun all winter means no first or last light either.
      if (point.winter === 0) expect(point.light).toBeNull();
    }
  });

  it('asks and answers in both languages', () => {
    for (const { q, a } of faq) {
      both(q);
      both(a);
    }
  });
});
