export function inspect(run, result, x, y) {
  if (result.status !== 'ready' || ![x, y].every(Number.isInteger) || x < 0 || x >= run.width || y < 0 || y >= run.height) throw Error('该像素无可检查的合成结果');
  const p = y * run.width + x;
  const winner = run.corrected[result.source[p]];
  const struck = [];
  if (result.strikes) for (const [order, pixels] of result.strikes) if (pixels.has(p)) struck.push(run.corrected[order].id);
  return { x, y, source: winner?.id ?? null, contributors: result.coverage[p], hot: Boolean(run.hot[p]), struck,
    clipped: run.corrected.filter((frame, index) => result.verdict[index].included && frame.clip[p]).map(frame => frame.id) };
}
