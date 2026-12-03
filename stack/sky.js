import { luminance } from './luminance.js';
import { median } from './median.js';
export function skyLevel(rgb, mask) {
  const values = [];
  for (let p = 0; p < mask.length; p += 3) if (!mask[p]) values.push(luminance(rgb, p * 3));
  return values.length ? median(values) : null;
}
