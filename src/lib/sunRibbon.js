import { shadeColor } from './shadeColor.js';

// The day's sun painted along the scrubber, as a CSS gradient.
// points: [{ minutes, points }], in time order, points being the share of the
// route in the sun, 0 to 100. inset: half the thumb, whose centre stops that
// far from each end of the track.
export function ribbonGradient(points, { min, max, inset }) {
  const inDay = points.filter(p => p.minutes >= min && p.minutes <= max);
  if (max <= min || inDay.length < 2) return '';
  const stops = inDay.map((p) => {
    const frac = (p.minutes - min) / (max - min);
    return `${shadeColor(1 - p.points / 100)} calc(${inset}px + (100% - ${inset * 2}px) * ${frac.toFixed(4)})`;
  });
  return `linear-gradient(to right, ${stops.join(', ')})`;
}
