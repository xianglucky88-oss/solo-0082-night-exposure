import { selection } from './selection.js';
import { winner } from './choose.js';
import { normalizeWeights } from './weights.js';
import { composeGround } from './ground.js';

function composeClassic(run, verdict) {
  const kept = run.corrected.filter((_, index) => verdict[index].included);
  if (kept.length === 0) return { status: 'empty', verdict };
  const rgb = new Float32Array(run.size * 3);
  const source = new Int16Array(run.size).fill(-1);
  const coverage = new Uint8Array(run.size);
  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    const { chosen, eligible } = winner(kept, p);
    coverage[p] = eligible;
    if (!chosen) continue;
    source[p] = chosen.order;
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = chosen.rgb[p * 3 + c];
  }
  return { status: 'ready', rgb, source, coverage, verdict };
}

export function compose(run, settings = {}) {
  const verdict = selection(run, settings);
  const rawWeights = settings.weights ?? settings.groundWeights ?? settings.weightMap ??
    settings.groundWeightMap ?? settings.ground?.weights ?? settings.ground?.weightMap;
  const weights = normalizeWeights(rawWeights, run.size);
  if (weights) return composeGround(run, settings, verdict, weights);
  return composeClassic(run, verdict);
}
