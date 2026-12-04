import { luminance } from './luminance.js';
import { median } from './median.js';
// mask：1 表示该像素不得参与天空取样（热点，或局部抖动退选的区域）。
export function skyLevel(rgb, mask) {
  const values = [];
  for (let p = 0; p < mask.length; p++) if (!mask[p]) values.push(luminance(rgb, p * 3));
  return values.length ? median(values) : null;
}
