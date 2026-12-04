import { trailPixels } from '../stack/preview.js';
import { provenance, provenanceContributions } from '../stack/provenance.js';
export function paint(canvas, run, result, mode) {
  canvas.width = run.width; canvas.height = run.height;
  if (result.status !== 'ready') return;
  let pixels;
  if (mode === 'origin') {
    pixels = result.mode === 'ground-weighted'
      ? provenanceContributions(result.contributions)
      : provenance(result.source);
  } else {
    pixels = trailPixels(result.rgb);
  }
  canvas.getContext('2d').putImageData(new ImageData(pixels, run.width, run.height), 0, 0);
}
export function coordinate(canvas, event) {
  const box = canvas.getBoundingClientRect();
  return [Math.floor((event.clientX - box.left) * canvas.width / box.width), Math.floor((event.clientY - box.top) * canvas.height / box.height)];
}
