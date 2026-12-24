import { describe, it, expect } from 'vitest';
import { buildShareQuery, parseShareQuery, withRoute } from '../src/lib/share.js';

describe('buildShareQuery', () => {
  it('encodes coords, labels and datetime', () => {
    const q = buildShareQuery({
      start: { lat: 46.5197, lng: 6.6323, label: 'Place de la Riponne, Lausanne' },
      end:   { lat: 46.5167, lng: 6.6291, label: 'Gare de Lausanne' },
      date: '2026-07-05',
      time: '14:30',
    });
    const p = new URLSearchParams(q);
    expect(p.get('from')).toBe('46.51970,6.63230');
    expect(p.get('to')).toBe('46.51670,6.62910');
    expect(p.get('fromq')).toBe('Place de la Riponne, Lausanne');
    expect(p.get('toq')).toBe('Gare de Lausanne');
    expect(p.get('dt')).toBe('2026-07-05T14:30');
  });

  it('omits labels and time when absent', () => {
    const q = buildShareQuery({
      start: { lat: 0, lng: 0 },
      end:   { lat: -33.8688, lng: 151.2093 },
      date: '2026-01-10',
      time: '',
    });
    const p = new URLSearchParams(q);
    expect(p.has('fromq')).toBe(false);
    expect(p.has('toq')).toBe(false);
    expect(p.get('dt')).toBe('2026-01-10');
  });
});

describe('parseShareQuery', () => {
  it('round-trips what buildShareQuery produces', () => {
    const q = buildShareQuery({
      start: { lat: 46.5197, lng: 6.6323, label: 'Riponne' },
      end:   { lat: 46.5167, lng: 6.6291, label: 'Gare' },
      date: '2026-07-05',
      time: '14:30',
    });
    const r = parseShareQuery('?' + q);
    expect(r.start).toEqual({ lat: 46.5197, lng: 6.6323, label: 'Riponne' });
    expect(r.end).toEqual({ lat: 46.5167, lng: 6.6291, label: 'Gare' });
    expect(r.date).toBe('2026-07-05');
    expect(r.time).toBe('14:30');
  });

  it('round-trips a stop, and leaves it out without one', () => {
    const trip = { start: { lat: 46.5, lng: 6.6 }, end: { lat: 46.6, lng: 6.7 }, date: '2026-07-05', time: '14:30' };
    const q = buildShareQuery({ ...trip, via: { lat: 46.55, lng: 6.65, label: 'Riponne' } });
    expect(parseShareQuery(q).via).toEqual({ lat: 46.55, lng: 6.65, label: 'Riponne' });
    expect(buildShareQuery(trip)).not.toContain('via');
  });

  it('falls back to "lat, lng" when a label is missing', () => {
    const r = parseShareQuery('?from=46.5,6.6&to=47.0,7.0');
    expect(r.start.label).toBe('46.50000, 6.60000');
    expect(r.end.label).toBe('47.00000, 7.00000');
  });

  it('returns nulls for missing or malformed params', () => {
    expect(parseShareQuery('')).toEqual({ start: null, end: null, via: null, date: null, time: null, route: null, loop: null, meet: false, onboarding: false });
    expect(parseShareQuery('?from=abc,def&to=1,2,3').start).toBeNull();
    expect(parseShareQuery('?from=46.5&to=47,7').start).toBeNull();
    expect(parseShareQuery('?from=46.5,6.6&dt=oops').date).toBeNull();
  });

  it('rejects out-of-range coordinates', () => {
    expect(parseShareQuery('?from=91,6.6').start).toBeNull();
    expect(parseShareQuery('?from=-91,6.6').start).toBeNull();
    expect(parseShareQuery('?to=46.5,181').end).toBeNull();
  });

  it('accepts a date-only dt', () => {
    const r = parseShareQuery('?dt=2026-07-05');
    expect(r.date).toBe('2026-07-05');
    expect(r.time).toBeNull();
  });

  it('round-trips the onboarding flag, and leaves it off by default', () => {
    const search = { start: { lat: 46.5, lng: 6.6 }, end: { lat: 46.6, lng: 6.7 }, date: '2026-07-15', time: '15:00' };
    expect(new URLSearchParams(buildShareQuery(search)).has('onboarding')).toBe(false);
    expect(parseShareQuery('?' + buildShareQuery(search)).onboarding).toBe(false);
    expect(parseShareQuery('?' + buildShareQuery({ ...search, onboarding: true })).onboarding).toBe(true);
  });

  it('only takes onboarding=1 as the flag', () => {
    expect(parseShareQuery('?onboarding=0').onboarding).toBe(false);
    expect(parseShareQuery('?onboarding').onboarding).toBe(false);
  });

  it('round-trips the route on screen, and leaves it out when unknown', () => {
    const search = { start: { lat: 46.5, lng: 6.6 }, end: { lat: 46.6, lng: 6.7 }, date: '2026-07-15', time: '15:00' };
    expect(parseShareQuery('?' + buildShareQuery({ ...search, route: 'shady' })).route).toBe('shady');
    expect(parseShareQuery('?' + buildShareQuery({ ...search, route: 'sunny' })).route).toBe('sunny');
    expect(new URLSearchParams(buildShareQuery(search)).has('r')).toBe(false);
    expect(new URLSearchParams(buildShareQuery({ ...search, route: 'both' })).has('r')).toBe(false);
  });

  it('ignores an r that names no route', () => {
    expect(parseShareQuery('?r=cloudy').route).toBeNull();
    expect(parseShareQuery('?r=').route).toBeNull();
  });
});

describe('withRoute', () => {
  it('swaps the route and keeps everything else', () => {
    const q = withRoute('?from=46.5,6.6&to=46.6,6.7&dt=2026-07-15T15:00&r=sunny', 'shady');
    const p = new URLSearchParams(q);
    expect(p.get('r')).toBe('shady');
    expect(p.get('from')).toBe('46.5,6.6');
    expect(p.get('dt')).toBe('2026-07-15T15:00');
  });

  it('adds the route to a link that had none', () => {
    expect(new URLSearchParams(withRoute('?from=46.5,6.6&to=46.6,6.7', 'sunny')).get('r')).toBe('sunny');
  });

  it('leaves the query alone for an unknown route', () => {
    expect(withRoute('?from=46.5,6.6&r=sunny', 'both')).toBe('from=46.5%2C6.6&r=sunny');
  });
});

describe('loop', () => {
  const place = { lat: 46.5167, lng: 6.6291 };

  it('survives the round trip', () => {
    const query = buildShareQuery({ start: place, end: place, date: '2026-08-15', time: '12:30', loop: 20 });
    expect(parseShareQuery(query).loop).toBe(20);
  });

  it('stays out of the link of an ordinary trip', () => {
    expect(buildShareQuery({ start: place, end: place, date: null, time: null })).not.toContain('loop');
  });

  it.each(['', 'abc', '0', '4', '61', '12.5', '-20'])('ignores loop=%s', (value) => {
    expect(parseShareQuery(`loop=${value}`).loop).toBeNull();
  });
});
