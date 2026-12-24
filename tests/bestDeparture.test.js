import { describe, it, expect } from 'vitest';
import { departureInstants, scoreDepartures, pickDeparture } from '../src/lib/bestDeparture.js';

const MIN = 60_000;
const at = (hm) => { const [h, m] = hm.split(':').map(Number); return (h * 60 + m) * MIN; };
// One 20-minute route: 10 points of sun are 2 minutes.
const day = (points) => Object.entries(points).map(([hm, p]) => ({ t: at(hm), routes: [{ points: p, minutes: p / 5 }] }));
const opts = { usable: () => true, isNow: true };

describe('departureInstants', () => {
  it('goes from the searched instant to sunset, never before it', () => {
    expect(departureInstants(at('14:07'), at('15:20'))).toEqual(['14:07', '14:15', '14:30', '14:45', '15:00', '15:07', '15:15'].map(at));
  });
  it('keeps the searched instant alone right before sunset', () => {
    expect(departureInstants(at('16:40'), at('16:44'))).toEqual([at('16:40')]);
  });
});

describe('scoreDepartures', () => {
  const routes = [{ id: 'a', duration: 600 }, { id: 'b', duration: 1200 }];
  it('keeps routes in place when the original list is sorted meanwhile', async () => {
    const list = [...routes];
    const rows = await scoreDepartures(list, [1, 2], {
      scoreAt: (rt) => (rt.id === 'a' ? 0.1 : 0.5),
      pause: async () => { list.reverse(); },
      stale: () => false,
    });
    expect(rows.map(r => r.routes.map(x => x.points))).toEqual([[10, 50], [10, 50]]);
    expect(rows[0].routes[1].minutes).toBe(10);
  });
  it('gives up once stale', async () => {
    let calls = 0;
    const rows = await scoreDepartures(routes, [1, 2], { scoreAt: () => { calls++; return 0; }, pause: async () => {}, stale: () => calls >= 1 });
    expect(rows).toBeNull();
    expect(calls).toBe(1);
  });
});

describe('pickDeparture', () => {
  it('offers the first good departure within the hour', () => {
    expect(pickDeparture(day({ '9:00': 20, '9:15': 25, '9:30': 48, '9:45': 50, '10:00': 40, '12:00': 80 }), 'sunny', opts))
      .toEqual({ kind: 'soon', minutes: 6, from: at('9:30'), to: at('9:30') });
  });
  it('else the best stretch before sunset', () => {
    expect(pickDeparture(day({ '9:00': 20, '10:00': 25, '12:00': 58, '12:15': 60, '12:30': 59, '12:45': 30 }), 'sunny', opts))
      .toEqual({ kind: 'later', minutes: 8, from: at('12:00'), to: at('12:30') });
  });
  it('says to leave now when an hour costs sun, only for a search about now', () => {
    const rows = day({ '14:00': 60, '14:30': 55, '15:00': 30 });
    expect(pickDeparture(rows, 'sunny', opts)).toEqual({ kind: 'now', minutes: 6, from: at('14:00'), to: at('14:00') });
    expect(pickDeparture(rows, 'sunny', { ...opts, isNow: false })).toBeNull();
  });
  it('for shade, only looks an hour ahead', () => {
    expect(pickDeparture(day({ '14:00': 60, '15:00': 30, '18:00': 0 }), 'shady', opts)).toMatchObject({ kind: 'soon', minutes: 6 });
    expect(pickDeparture(day({ '14:00': 60, '15:00': 58, '18:00': 0 }), 'shady', opts)).toBeNull();
  });
  it('says nothing for a small gain, in points or in minutes', () => {
    expect(pickDeparture(day({ '9:00': 20, '9:30': 29 }), 'sunny', opts)).toBeNull();
    const short = [['9:00', 0], ['9:30', 30]].map(([hm, p]) => ({ t: at(hm), routes: [{ points: p, minutes: p / 25 }] }));
    expect(pickDeparture(short, 'sunny', opts)).toBeNull();
  });
  it('skips unusable hours, and stays silent when the searched one is', () => {
    const rows = day({ '9:00': 20, '9:30': 60, '9:45': 40 });
    expect(pickDeparture(rows, 'sunny', { ...opts, usable: t => t !== at('9:30') })).toMatchObject({ from: at('9:45') });
    expect(pickDeparture(rows, 'sunny', { ...opts, usable: t => t !== at('9:00') })).toBeNull();
  });
  it('compares the route each tab shows: sunniest or shadiest', () => {
    const rows = [
      { t: at('9:00'), routes: [{ points: 50, minutes: 10 }, { points: 20, minutes: 4 }] },
      { t: at('9:30'), routes: [{ points: 52, minutes: 10 }, { points: 5, minutes: 1 }] },
    ];
    expect(pickDeparture(rows, 'sunny', opts)).toBeNull();
    expect(pickDeparture(rows, 'shady', opts)).toMatchObject({ kind: 'soon', minutes: 3 });
  });
});
