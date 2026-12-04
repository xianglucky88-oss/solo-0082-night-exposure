export function summarize(run, result) {
  const sources = run.corrected.map(f => ({ id: f.id, pixels: 0 }));
  const excluded = run.hot.reduce((sum, value) => sum + value, 0);
  for (const index of result.source ?? []) if (index >= 0) sources[index].pixels++;
  const unresolved = result.status === 'ready' ? run.size - excluded - sources.reduce((sum, entry) => sum + entry.pixels, 0) : null;
  const jitter = run.jitterDiagnostics
    ? Object.fromEntries([...run.jitterDiagnostics].map(([frame, regions]) => [frame, regions.map(region => ({
      id: region.id, excluded: region.excluded, reason: region.reason, usableCount: region.usableCount,
      windows: region.windows.map(w => ({ id: w.id, status: w.status, reason: w.reason, brightPoints: w.brightPoints })),
    }))]))
    : {};
  return { dimensions: [run.width, run.height], reference: run.reference, darkCount: run.darkCount, removedHotPixels: excluded, unresolved, status: result.status, frames: result.verdict, sources, jitter };
}
