import { selection } from './selection.js';
import { winner } from './choose.js';
import { calibrate } from './calibration.js';
import { gridWinner } from './trans-grid.js';

export function compose(run, settings) {
  const verdict = selection(run, settings);
  const included = verdict.map(row => row.included);
  const kept = run.corrected.filter((_, index) => included[index]);
  if (kept.length === 0) return { status: 'empty', verdict };
  const rgb = new Float32Array(run.size * 3);
  const source = new Int16Array(run.size).fill(-1);
  const coverage = new Uint8Array(run.size);

  if (settings.calibration) {
    const calibration = calibrate(run, settings.calibration);
    calibration.included = included;
    // 帧级排除仍然适用：被排除帧不参与网格竞争。
    for (let p = 0; p < run.size; p++) {
      // 热像素等像素级排除仍然适用。
      if (run.hot[p]) continue;
      const x = p % run.width, y = Math.floor(p / run.width);
      const { chosen, eligible } = gridWinner(calibration, p, x, y);
      coverage[p] = eligible;
      if (!chosen) continue;
      source[p] = chosen.order;
      for (let c = 0; c < 3; c++) rgb[p * 3 + c] = chosen.display[c];
    }
    return { status: 'ready', rgb, source, coverage, verdict, calibration, missing: missingCount(run, source) };
  }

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

function missingCount(run, source) {
  let count = 0;
  for (let p = 0; p < run.size; p++) if (!run.hot[p] && source[p] < 0) count++;
  return count;
}
