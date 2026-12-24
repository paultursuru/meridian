import { describe, it, expect } from 'vitest';
import { ribbonGradient } from '../src/lib/sunRibbon.js';
import { quarterHours } from '../src/lib/bestDeparture.js';

const rail = { min: 480, max: 960, inset: 8 };

describe('ribbonGradient', () => {
  it('places each hour where the thumb stands for it, from shade to sun', () => {
    expect(ribbonGradient([{ minutes: 480, points: 0 }, { minutes: 720, points: 50 }, { minutes: 960, points: 100 }], rail)).toBe(
      'linear-gradient(to right, rgb(231,135,255) calc(8px + (100% - 16px) * 0.0000), '
      + 'rgb(239,190,182) calc(8px + (100% - 16px) * 0.5000), rgb(247,245,109) calc(8px + (100% - 16px) * 1.0000))');
  });
  it('leaves out what falls off the rail', () => {
    const inside = [{ minutes: 500, points: 10 }, { minutes: 600, points: 20 }];
    expect(ribbonGradient([{ minutes: 470, points: 90 }, ...inside, { minutes: 970, points: 90 }], rail)).toBe(ribbonGradient(inside, rail));
  });
  it('paints nothing without two hours, or on a rail with no length', () => {
    expect(ribbonGradient([{ minutes: 500, points: 10 }], rail)).toBe('');
    expect(ribbonGradient([{ minutes: 500, points: 10 }, { minutes: 500, points: 20 }], { ...rail, min: 500, max: 500 })).toBe('');
  });
});

describe('quarterHours', () => {
  it('keeps the round quarters, both ends included', () => {
    const at = (h, m) => (h * 60 + m) * 60_000;
    expect(quarterHours(at(8, 7), at(8, 45))).toEqual([at(8, 15), at(8, 30), at(8, 45)]);
    expect(quarterHours(at(8, 15), at(8, 14))).toEqual([]);
  });
});
