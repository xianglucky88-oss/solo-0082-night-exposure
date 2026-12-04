import { trailPixels } from '../stack/preview.js';
import { provenance, bandPixels } from '../stack/provenance.js';
export function paint(canvas, run, result, mode) {
  canvas.width = run.width; canvas.height = run.height;
  if (result.status !== 'ready') return;
  const pixels = mode === 'origin' ? (result.mode === 'timed' ? bandPixels(result) : provenance(result.source)) : trailPixels(result.rgb);
  canvas.getContext('2d').putImageData(new ImageData(pixels, run.width, run.height), 0, 0);
}
export function coordinate(canvas, event) {
  const box = canvas.getBoundingClientRect();
  return [Math.floor((event.clientX - box.left) * canvas.width / box.width), Math.floor((event.clientY - box.top) * canvas.height / box.height)];
}
