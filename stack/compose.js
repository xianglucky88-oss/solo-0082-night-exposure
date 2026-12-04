import { selection } from './selection.js';
import { winner } from './choose.js';
export function compose(run, settings) {
  const verdict = selection(run, settings);
  const kept = run.corrected.filter((_, index) => verdict[index].included);
  if (kept.length === 0) return { status: 'empty', verdict };
  const rgb = new Float32Array(run.size * 3);
  const source = new Int16Array(run.size).fill(-1);
  const coverage = new Uint8Array(run.size);
  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    // 退选掩膜按帧提供：强制保留只绕过天空门槛，不会让退选区域重新参与选片。
    const { chosen, eligible } = winner(kept, p, run.jitterMasks ?? null);
    coverage[p] = eligible;
    if (!chosen) continue;
    source[p] = chosen.order;
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = chosen.rgb[p * 3 + c];
  }
  return { status: 'ready', rgb, source, coverage, verdict };
}
