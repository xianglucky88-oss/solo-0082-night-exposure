import { skyLevel } from './sky.js';
// excluded：局部抖动退选掩膜（可选）。天空亮度只从仍可用的区域取样，
// 热点与退选像素都不计入；整帧过曝比例规则照旧，在全帧上统计。
export function measure(frame, hot, excluded = null) {
  const clipped = frame.clip.reduce((sum, bit) => sum + bit, 0) / hot.length;
  const blocked = excluded
    ? Uint8Array.from({ length: hot.length }, (_, p) => hot[p] || excluded[p])
    : hot;
  return { id: frame.id, sky: skyLevel(frame.rgb, blocked), clipped };
}
export function flag({ sky, clipped }, threshold) {
  if (sky === null) return 'no-reference';
  if (clipped > 0.14) return 'clipped';
  if (sky > threshold) return 'bright-sky';
  return null;
}
