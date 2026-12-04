export function inspect(run, result, x, y) {
  if (result.status !== 'ready' || ![x, y].every(Number.isInteger) || x < 0 || x >= run.width || y < 0 || y >= run.height) {
    throw Error('该像素无可检查的合成结果');
  }
  const p = y * run.width + x;

  if (result.mode !== 'ground-weighted') {
    const winnerFrame = run.corrected[result.source[p]];
    return {
      x, y,
      source: winnerFrame?.id ?? null,
      contributors: result.coverage[p],
      hot: Boolean(run.hot[p]),
      clipped: run.corrected.filter((frame, index) => result.verdict[index].included && frame.clip[p]).map(frame => frame.id)
    };
  }

  const mix = (result.contributions[p] ?? []).map(part => ({
    role: part.role,
    index: part.index,
    id: run.corrected[part.index]?.id ?? null,
    weight: part.weight
  }));
  const missing = [];
  if (!run.hot[p]) {
    if (result.missingSky[p]) missing.push('sky');
    if (result.missingGround[p]) missing.push('ground');
  }

  const skyIndex = result.skySource[p];
  const groundIndex = result.groundSource[p];
  return {
    x, y,
    mode: 'ground-weighted',
    hot: Boolean(run.hot[p]),
    weight: result.weights[p],
    colored: mix.length > 0,
    source: mix[0]?.id ?? null,
    mix,
    contributions: mix,
    skyAvailable: skyIndex >= 0 ? { index: skyIndex, id: run.corrected[skyIndex].id } : null,
    groundAvailable: groundIndex >= 0 ? { index: groundIndex, id: run.corrected[groundIndex].id } : null,
    skyContributors: result.skyEligible[p],
    groundContributors: result.groundEligible[p],
    missing,
    clipped: run.corrected
      .filter((frame, index) => (result.roles[index].skyRole.included || result.roles[index].groundRole.included) && frame.clip[p])
      .map(frame => frame.id)
  };
}
