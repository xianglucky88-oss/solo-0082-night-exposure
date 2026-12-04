import { trailPixels } from '../stack/preview.js';
import { provenance } from '../stack/provenance.js';
export function paint(canvas, run, result, mode) {
  canvas.width = run.width; canvas.height = run.height;
  if (result.status !== 'ready') return;
  const pixels = mode === 'origin' ? provenance(result.source) : trailPixels(result.rgb);
  canvas.getContext('2d').putImageData(new ImageData(pixels, run.width, run.height), 0, 0);
}
// 在预览上叠加参考窗、复测窗和天空质检区的方框，不进入下载图像。
export function drawWindows(overlay, run) {
  overlay.width = run.width; overlay.height = run.height;
  const context = overlay.getContext('2d');
  context.clearRect(0, 0, run.width, run.height);
  if (!run.spec) return;
  const zones = [
    ...run.spec.reference.map(window => ({ window, color: '#7cd9a0' })),
    ...run.spec.recheck.map(window => ({ window, color: '#78b7ff' })),
    { window: run.spec.quality, color: '#ffd166' }
  ];
  context.lineWidth = 1;
  context.font = '6px system-ui';
  for (const { window, color } of zones) {
    context.strokeStyle = color;
    context.strokeRect(window.x + 0.5, window.y + 0.5, window.width - 1, window.height - 1);
    context.fillStyle = color;
    context.fillText(window.id, window.x + 1, Math.max(6, window.y - 2));
  }
}

export function coordinate(canvas, event) {
  const box = canvas.getBoundingClientRect();
  return [Math.floor((event.clientX - box.left) * canvas.width / box.width), Math.floor((event.clientY - box.top) * canvas.height / box.height)];
}
