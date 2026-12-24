import { describe, it, expect } from 'vitest';
import { STAY_S, fairestSpot, meetingSpots, pickMeetings } from '../src/lib/meeting.js';

// West to east along a parallel: 0.01° is about 765 m.
function route({ to = 6.62, elevations = [400, 400, 400, 400, 400], duration = 1200, lat = 46.52 } = {}) {
  const n = elevations.length - 1;
  const coordinates = elevations.map((ele, i) => [6.60 + (to - 6.60) * i / n, lat, ele]);
  let up = 0, down = 0;
  for (let i = 1; i <= n; i++) {
    up += Math.max(0, elevations[i] - elevations[i - 1]);
    down += Math.max(0, elevations[i - 1] - elevations[i]);
  }
  return { geometry: { coordinates }, distance: 1530, duration: duration + up * 2.4, elevation: { up, down } };
}
const gap = s => Math.abs(s.fromStart - s.fromEnd);

describe('meetingSpots', () => {
  it('stays where neither walks much longer than the other', () => {
    const spots = meetingSpots(route());
    expect(spots.length).toBeGreaterThan(5);
    // A fifth of a 20 minute way.
    for (const s of spots) expect(gap(s)).toBeLessThanOrEqual(240);
    const best = fairestSpot(spots);
    expect(best.lng).toBeCloseTo(6.61, 3);
    expect(best.fromStart + best.fromEnd).toBeCloseTo(1200, 5);
  });

  it('moves the middle towards whoever climbs', () => {
    const up = fairestSpot(meetingSpots(route({ elevations: [400, 425, 450, 475, 500] })));
    const down = fairestSpot(meetingSpots(route({ elevations: [500, 475, 450, 425, 400] })));
    expect(up.lng).toBeLessThan(6.6095);
    expect(down.lng).toBeGreaterThan(6.6105);
    expect(up.lng - 6.60).toBeCloseTo(6.62 - down.lng, 3);
  });

  it('gives two minutes either way on a short route', () => {
    const spots = meetingSpots(route({ duration: 300 }));
    expect(Math.max(...spots.map(gap))).toBeGreaterThan(60);
    expect(Math.max(...spots.map(gap))).toBeLessThanOrEqual(120);
  });

  it('has none between two people at the same place', () => {
    expect(meetingSpots(route({ to: 6.60 }))).toEqual([]);
  });
});

describe('pickMeetings', () => {
  const rt = route();
  const spots = meetingSpots(rt);
  const pick = shadeAt => pickMeetings([rt], () => spots, shadeAt);

  it('finds a sunny and a shady spot on a single route', () => {
    const { sunny, shady } = pick((lat, lng) => (lng > 6.6105 ? 0 : 1));
    expect(sunny.sun).toBe(1);
    expect(shady.sun).toBe(0);
    expect(sunny.lng).toBeGreaterThan(6.6105);
    expect(sunny.rt).toBe(rt);
  });

  it('takes the fairest of the spots as good as the best', () => {
    const { sunny, shady } = pick(() => 0);
    expect(sunny).toEqual(shady);
    expect(sunny.lng).toBe(fairestSpot(spots).lng);
  });

  it('judges the half hour after the last one arrives', () => {
    const asked = new Set();
    const lone = [fairestSpot(spots)];
    pickMeetings([rt], () => lone, (lat, lng, s) => { asked.add(s); return 0; });
    const met = Math.max(lone[0].fromStart, lone[0].fromEnd);
    expect([...asked]).toEqual([met, met + STAY_S / 3, met + STAY_S * 2 / 3, met + STAY_S]);
  });

  it('looks over every route', () => {
    const north = route({ lat: 46.53 });
    const known = new Map([[rt, spots], [north, meetingSpots(north)]]);
    const { sunny, shady } = pickMeetings([rt, north], r => known.get(r), lat => (lat > 46.525 ? 0 : 1));
    expect(sunny.rt).toBe(north);
    expect(shady.rt).toBe(rt);
  });
});
