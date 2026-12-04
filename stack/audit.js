// 逐帧背景校平证据：平面选择、参考窗与独立复测窗的预测/实测对照。
export function levelingReport(run, result = null) {
  const rows = run.corrected.map((frame, index) => {
    const report = frame.leveling;
    const verdict = result?.verdict[index];
    return {
      id: frame.id,
      passed: Boolean(report?.passed),
      reason: report?.reason ?? null,
      base: report?.base ?? null,
      tried: report?.tried ?? null,
      qualified: report?.qualified ?? null,
      residual: report?.residual ?? null,
      windows: report?.windows?.map(window => ({ kind: window.kind, id: window.id, predicted: window.predicted, median: window.median, difference: window.difference, tolerance: window.tolerance, valid: window.valid, minPixels: window.minPixels, ok: window.ok })) ?? null,
      included: verdict?.included ?? null,
      issue: verdict?.issue ?? null,
      blocked: verdict?.blocked ?? null
    };
  });
  return { enabled: Boolean(run.spec), quality: run.spec ? { id: run.spec.quality.id, minPixels: run.spec.quality.minPixels, area: run.spec.quality.area } : null, frames: rows };
}
