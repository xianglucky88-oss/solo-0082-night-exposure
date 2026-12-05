import { trailPixels } from '../stack/preview.js';
import { provenance } from '../stack/provenance.js';
export function paint(canvas, run, result, view) {
  canvas.width = run.width; canvas.height = run.height;
  const context = canvas.getContext('2d');
  if (view.mode === 'mark') {
    const frame = run.corrected[view.markFrame];
    if (frame) context.putImageData(new ImageData(trailPixels(frame.rgb), run.width, run.height), 0, 0);
  } else {
    if (result.status !== 'ready') return;
    const pixels = view.mode === 'origin' ? provenance(result.source) : trailPixels(result.rgb);
    context.putImageData(new ImageData(pixels, run.width, run.height), 0, 0);
  }
  overlay(context, view);
}
function overlay(context, view) {
  context.lineWidth = 0.8;
  if (view.mode !== 'mark') for (const chain of view.chains ?? []) {
    context.strokeStyle = chain.confirmed ? '#ff5544' : chain.pending ? '#ffaa22' : '#666677';
    context.setLineDash(chain.confirmed ? [] : [3, 2]);
    context.beginPath();
    chain.nodes.forEach((node, i) => i ? context.lineTo(node.x, node.y) : context.moveTo(node.x, node.y));
    context.stroke();
  }
  context.setLineDash([]);
  for (const mark of view.marks ?? []) {
    if (view.mode === 'mark' && mark.order !== view.markFrame) continue;
    context.strokeStyle = mark.role === 'anchor' ? '#ff4444' : '#ffee55';
    context.beginPath();
    context.arc(mark.x, mark.y, mark.radius, 0, Math.PI * 2);
    context.stroke();
  }
}
export function coordinate(canvas, event) {
  const box = canvas.getBoundingClientRect();
  return [Math.floor((event.clientX - box.left) * canvas.width / box.width), Math.floor((event.clientY - box.top) * canvas.height / box.height)];
}
