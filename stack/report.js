export function summarize(run, result) {
  const sources = run.corrected.map(f => ({ id: f.id, pixels: 0 }));
  const excluded = run.hot.reduce((sum, value) => sum + value, 0);
  for (const index of result.source ?? []) if (index >= 0) sources[index].pixels++;
  const unresolved = result.status === 'ready' ? run.size - excluded - sources.reduce((sum, entry) => sum + entry.pixels, 0) : null;
  const strikes = result.strikes ? [...result.strikes.entries()].map(([order, pixels]) => ({ id: run.corrected[order].id, pixels: pixels.size })) : [];
  return { dimensions: [run.width, run.height], reference: run.reference, darkCount: run.darkCount, removedHotPixels: excluded, unresolved, status: result.status, frames: result.verdict, sources, strikes };
}
