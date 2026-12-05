import { selection } from './selection.js';
import { winner } from './choose.js';
export function compose(run, settings) {
  const verdict = selection(run, settings);
  const kept = run.corrected.filter((_, index) => verdict[index].included);
  if (kept.length === 0) return { status: 'empty', verdict };
  const strikes = settings.strikes ?? null; // 已确认飞机链的逐帧像素,只来自保留帧之外的排除不影响竞争
  const rgb = new Float32Array(run.size * 3);
  const source = new Int16Array(run.size).fill(-1);
  const coverage = new Uint8Array(run.size);
  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    const { chosen, eligible } = winner(kept, p, strikes);
    coverage[p] = eligible;
    if (!chosen) continue;
    source[p] = chosen.order;
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = chosen.rgb[p * 3 + c];
  }
  return { status: 'ready', rgb, source, coverage, verdict, strikes };
}
