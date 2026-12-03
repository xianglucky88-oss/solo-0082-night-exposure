import { median } from './median.js';
export function darkRate(darks, channels) {
  if (!darks.length) return new Float32Array(channels);
  return Float32Array.from({ length: channels }, (_, i) => median(darks.map(d => d.raw[i] / d.exposure)));
}
