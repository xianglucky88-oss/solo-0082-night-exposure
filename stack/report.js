export function summarize(run, result) {
  if (result.mode === 'timed') return summarizeTimed(run, result);
  const sources = run.corrected.map(f => ({ id: f.id, pixels: 0 }));
  const excluded = run.hot.reduce((sum, value) => sum + value, 0);
  for (const index of result.source ?? []) if (index >= 0) sources[index].pixels++;
  const unresolved = result.status === 'ready' ? run.size - excluded - sources.reduce((sum, entry) => sum + entry.pixels, 0) : null;
  return { dimensions: [run.width, run.height], reference: run.reference, darkCount: run.darkCount, removedHotPixels: excluded, unresolved, status: result.status, frames: result.verdict, sources };
}
function summarizeTimed(run, result) {
  const bandCount = result.plan.bands.length;
  const bands = result.plan.bands.map((band, index) => ({ index, start: band.start, end: band.end, color: band.color, pixels: 0, brightness: 0 }));
  const sources = run.corrected.map(f => ({ id: f.id, pixels: 0 }));
  const contributions = [];
  let coveredPixels = 0;
  if (result.status === 'ready') {
    for (let p = 0; p < run.size; p++) {
      let any = false;
      for (let band = 0; band < bandCount; band++) {
        const order = result.assignFrame[p * bandCount + band];
        if (order < 0) continue;
        any = true;
        const overlap = Number(result.assignOverlap[p * bandCount + band].toFixed(9));
        const brightness = Number(result.assignBrightness[p * bandCount + band].toFixed(9));
        bands[band].pixels++;
        bands[band].brightness += brightness;
        sources[order].pixels++;
        contributions.push({ x: p % run.width, y: Math.floor(p / run.width), band, frame: run.corrected[order].id, overlap, brightness });
      }
      if (any) coveredPixels++;
    }
  }
  for (const band of bands) band.brightness = Number(band.brightness.toFixed(9));
  const excluded = run.hot.reduce((sum, value) => sum + value, 0);
  const unresolved = result.status === 'ready' ? run.size - excluded - coveredPixels : null;
  return { dimensions: [run.width, run.height], reference: run.reference, darkCount: run.darkCount, removedHotPixels: excluded, unresolved, status: result.status, mode: 'timed', bands, frames: result.verdict, sources, contributions };
}
