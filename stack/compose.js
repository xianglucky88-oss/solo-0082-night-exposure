import { selection } from './selection.js';
import { winner, levelWinner } from './choose.js';

export function compose(run, settings) {
  const verdict = selection(run, settings);
  const kept = run.corrected.filter((_, index) => verdict[index].included);
  if (kept.length === 0) return { status: 'empty', verdict, leveling: Boolean(run.spec) };
  const levelled = Boolean(run.spec);
  const pick = levelled ? levelWinner : winner;
  const rgb = new Float32Array(run.size * 3);
  const source = new Int16Array(run.size).fill(-1);
  const coverage = new Uint8Array(run.size);
  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    const { chosen, eligible } = pick(kept, p);
    coverage[p] = eligible;
    if (!chosen) continue;
    source[p] = chosen.order;
    const values = levelled ? chosen.flat : chosen.rgb;
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = values[p * 3 + c];
  }
  return { status: 'ready', rgb, source, coverage, verdict, leveling: levelled };
}
