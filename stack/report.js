export function summarize(run, result) {
  const sources = run.corrected.map(f => ({ id: f.id, pixels: 0 }));
  const excluded = run.hot.reduce((sum, value) => sum + value, 0);
  for (const index of result.source ?? []) if (index >= 0) sources[index].pixels++;
  const unresolved = result.status === 'ready' ? run.size - excluded - sources.reduce((sum, entry) => sum + entry.pixels, 0) : null;
  const summary = { dimensions: [run.width, run.height], reference: run.reference, mode: run.mode, darkCount: run.darkCount, removedHotPixels: excluded, unresolved, status: result.status, frames: result.verdict, sources };
  if (run.mode === 'temperature') {
    summary.calibration = {
      readoutError: run.calibration.error,
      registeredTemperatures: run.calibration.temperatures,
      perFrame: run.corrected.map(frame => ({
        id: frame.id,
        temperature: frame.temperature,
        eligiblePixels: frame.eligible.reduce((sum, bit) => sum + bit, 0),
        blockedPixels: frame.eligible.length - frame.eligible.reduce((sum, bit) => sum + bit, 0),
        reasons: tally(frame.reason)
      }))
    };
  }
  return summary;
}
function tally(reasons) {
  const out = {};
  for (const reason of reasons) if (reason) out[reason] = (out[reason] ?? 0) + 1;
  return out;
}
