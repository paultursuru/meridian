// Gradient endpoints: the brand's light yellow (sun, #f0f2a0) and violet
// (shade, #e8c8f0), a little less pale for contrast.
const SUN_RGB   = [247, 245, 109];
const SHADE_RGB = [231, 135, 255];

// 0 is full sun, 1 full shade.
export function shadeColor(shade) {
  return `rgb(${SUN_RGB.map((sun, i) => Math.round(sun + (SHADE_RGB[i] - sun) * shade)).join(',')})`;
}
