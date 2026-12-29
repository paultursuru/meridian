import { describe, it, expect } from 'vitest';
import { news } from '../src/data/news';

describe('the news entries', () => {
  it('have anchors of their own', () => {
    expect(new Set(news.map(entry => entry.id)).size).toBe(news.length);
    for (const { id } of news) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it('run from the newest to the oldest, on real dates', () => {
    const dates = news.map(entry => entry.date);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const date of dates) expect(new Date(date).toISOString().slice(0, 10)).toBe(date);
  });
});
