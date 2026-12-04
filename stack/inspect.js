import { gridCandidate } from './trans-grid.js';

export function inspect(run, result, x, y) {
  if (result.status !== 'ready' || ![x, y].every(Number.isInteger) || x < 0 || x >= run.width || y < 0 || y >= run.height) throw Error('该像素无可检查的合成结果');
  const p = y * run.width + x;
  const winner = run.corrected[result.source[p]];
  const base = {
    x, y, source: winner?.id ?? null, contributors: result.coverage[p], hot: Boolean(run.hot[p]),
    clipped: run.corrected.filter((frame, index) => result.verdict[index].included && frame.clip[p]).map(frame => frame.id)
  };
  if (!result.calibration) return base;

  // 点查与成片共用同一份校准结果与同一套权重。
  const calibration = result.calibration;
  const candidates = [];
  for (const frameGrid of calibration.frames) {
    if (calibration.included && !calibration.included[frameGrid.order]) continue;
    const candidate = gridCandidate(calibration, frameGrid, p, x, y);
    candidates.push({
      id: frameGrid.id,
      eligible: candidate.eligible,
      reason: candidate.eligible ? null : candidate.reason,
      typical: candidate.typical ?? null,
      upper: candidate.upper ?? null,
      background: candidate.background ?? null,
      conservative: candidate.conservative ?? null
    });
  }
  const chosenOrder = result.source[p];
  return {
    ...base,
    missing: chosenOrder < 0 && !run.hot[p],
    transmission: chosenOrder >= 0 ? {
      typical: candidates[chosenOrder].typical,
      upper: candidates[chosenOrder].upper
    } : null,
    candidates
  };
}
