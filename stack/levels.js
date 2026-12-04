import { median } from './median.js';
import { luminance } from './luminance.js';

export function sampleWindow(frame, window, pixels = frame.rgb) {
  const samples = [[], [], []];
  const lights = [];
  let area = 0, valid = 0, hot = 0, clipped = 0;
  for (let y = window.y; y < window.y + window.height; y++) for (let x = window.x; x < window.x + window.width; x++) {
    area++;
    const p = y * frame.width + x;
    if (frame.hot[p]) { hot++; continue; }
    if (frame.clip[p]) { clipped++; continue; }
    valid++;
    const at = p * 3;
    samples[0].push(pixels[at]);
    samples[1].push(pixels[at + 1]);
    samples[2].push(pixels[at + 2]);
    lights.push(luminance(pixels, at));
  }
  return {
    id: window.id, area, valid, hot, clipped, minPixels: window.minPixels,
    effective: valid >= window.minPixels,
    medians: samples.map(values => values.length ? median(values) : null),
    luminance: lights.length ? median(lights) : null
  };
}

export function centerValue(model, center) {
  const [cx, cy] = center;
  return [0, 1, 2].map(c => model[c][0] + model[c][1] * cx + model[c][2] * cy);
}
