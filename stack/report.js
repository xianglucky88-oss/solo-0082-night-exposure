import { levelingReport } from './audit.js';

function reason(row) {
  if (row.blocked) return row.leveling ?? 'background';
  if (row.override === true) return 'override-keep';
  if (row.override === false) return 'override-drop';
  if (row.issue) return row.issue;
  return 'kept';
}

export function summarize(run, result) {
  const sources = run.corrected.map(f => ({ id: f.id, pixels: 0 }));
  const excluded = run.hot.reduce((sum, value) => sum + value, 0);
  for (const index of result.source ?? []) if (index >= 0) sources[index].pixels++;
  const unresolved = result.status === 'ready' ? run.size - excluded - sources.reduce((sum, entry) => sum + entry.pixels, 0) : null;
  const audit = levelingReport(run, result);
  const frames = audit.frames.map((frame, index) => {
    const row = result.verdict[index];
    return {
      id: frame.id, included: row.included, issue: row.issue, override: row.override, blocked: row.blocked,
      reason: reason({ ...row, leveling: frame.reason }), leveling: audit.enabled ? { passed: frame.passed, reason: frame.reason, tried: frame.tried, qualified: frame.qualified, base: frame.base, residual: frame.residual, windows: frame.windows } : null
    };
  });
  return {
    dimensions: [run.width, run.height], reference: run.reference, darkCount: run.darkCount,
    removedHotPixels: excluded, unresolved, status: result.status, leveling: result.leveling,
    quality: audit.quality, frames, sources
  };
}
