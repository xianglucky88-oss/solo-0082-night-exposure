export function inspect(run, result, x, y) {
  if (result.status !== 'ready' || ![x, y].every(Number.isInteger) || x < 0 || x >= run.width || y < 0 || y >= run.height) throw Error('该像素无可检查的合成结果');
  const p = y * run.width + x;
  const clipped = run.corrected.filter((frame, index) => result.verdict[index].included && frame.clip[p]).map(frame => frame.id);
  if (result.mode === 'timed') {
    const bandCount = result.plan.bands.length, contributions = [];
    for (let band = 0; band < bandCount; band++) {
      const order = result.assignFrame[p * bandCount + band];
      if (order < 0) continue;
      contributions.push({ band, frame: run.corrected[order].id, overlap: result.assignOverlap[p * bandCount + band], brightness: result.assignBrightness[p * bandCount + band] });
    }
    return { x, y, mode: 'timed', contributions, contributors: result.candidates[p], hot: Boolean(run.hot[p]), clipped };
  }
  const winner = run.corrected[result.source[p]];
  return { x, y, mode: 'bright', source: winner?.id ?? null, contributors: result.coverage[p], hot: Boolean(run.hot[p]), clipped };
}
