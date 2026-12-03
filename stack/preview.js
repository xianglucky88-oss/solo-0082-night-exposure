import { encode } from './srgb.js';
export function trailPixels(values) {
  const pixels = new Uint8ClampedArray(values.length / 3 * 4);
  for (let p = 0; p < pixels.length / 4; p++) {
    for (let c = 0; c < 3; c++) pixels[p * 4 + c] = encode(values[p * 3 + c]);
    pixels[p * 4 + 3] = 255;
  }
  return pixels;
}
