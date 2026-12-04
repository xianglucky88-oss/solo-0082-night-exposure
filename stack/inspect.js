import { centerValue } from './levels.js';

export function inspect(run, result, x, y) {
  if (result.status !== 'ready' || ![x, y].every(Number.isInteger) || x < 0 || x >= run.width || y < 0 || y >= run.height) throw Error('该像素无可检查的合成结果');
  const p = y * run.width + x;
  const winner = run.corrected[result.source[p]];
  const background = winner?.leveling?.passed ? centerValue(winner.leveling.model, [x, y]) : null;
  return { x, y, source: winner?.id ?? null, contributors: result.coverage[p], hot: Boolean(run.hot[p]),
    clipped: run.corrected.filter((frame, index) => result.verdict[index].included && frame.clip[p]).map(frame => frame.id),
    background, base: winner?.leveling?.base ?? null, excess: winner?.above ? [winner.above[p * 3], winner.above[p * 3 + 1], winner.above[p * 3 + 2]] : null };
}
