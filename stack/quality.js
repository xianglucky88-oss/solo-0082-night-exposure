import { median } from './median.js';
import { luminance } from './luminance.js';
import { sampleWindow } from './levels.js';

function skyLevel(rgb, mask) {
  const values = [];
  for (let p = 0; p < mask.length; p += 3) if (!mask[p]) values.push(luminance(rgb, p * 3));
  return values.length ? median(values) : null;
}

// 有配置时读取独立质检区的校平亮度；未配置（关闭校平）时沿用整片天空中位值。
export function measure(frame, hot, spec = null) {
  const clipped = frame.clip.reduce((sum, bit) => sum + bit, 0) / hot.length;
  if (!spec) return { id: frame.id, sky: skyLevel(frame.rgb, hot), clipped };
  if (!frame.leveling?.passed) return { id: frame.id, sky: null, clipped, leveling: frame.leveling?.reason ?? 'no-plane' };
  const region = sampleWindow(frame, spec.quality, frame.flat);
  if (region.valid < region.minPixels) return { id: frame.id, sky: null, clipped, qualityValid: region.valid, qualityMinPixels: region.minPixels, leveling: `${region.id} 有效像素不足（${region.valid} < ${region.minPixels}）` };
  return { id: frame.id, sky: region.luminance, clipped, qualityValid: region.valid, qualityMinPixels: region.minPixels, leveling: null };
}

export function flag({ sky, clipped, leveling }, threshold) {
  if (leveling) return 'no-plane';
  if (sky === null) return 'no-reference';
  if (clipped > 0.14) return 'clipped';
  if (sky > threshold) return 'bright-sky';
  return null;
}
