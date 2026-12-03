import { skyLevel } from './sky.js';
export function measure(frame, hot) {
  const clipped = frame.clip.reduce((sum, bit) => sum + bit, 0) / hot.length;
  return { id: frame.id, sky: skyLevel(frame.rgb, hot), clipped };
}
export function flag({ sky, clipped }, threshold) {
  if (sky === null) return 'no-reference';
  if (clipped > 0.14) return 'clipped';
  if (sky > threshold) return 'bright-sky';
  return null;
}
