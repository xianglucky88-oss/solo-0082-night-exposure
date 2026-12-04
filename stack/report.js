function compactGround(ground) {
  return {
    selectedId: ground.selectedId,
    selectedOrder: ground.selectedOrder,
    frontier: ground.frontier,
    dominated: ground.dominated,
    explicit: ground.explicit,
    candidates: ground.candidates.map(candidate => ({
      id: candidate.id,
      order: candidate.order,
      effectivePoints: candidate.effectivePoints,
      groundWeight: candidate.groundWeight,
      suppliedGroundPoints: candidate.suppliedGroundPoints
    }))
  };
}

function weightedSummary(run, result, excludedHot) {
  const sources = run.corrected.map(frame => ({
    id: frame.id,
    pixels: 0,
    weight: 0,
    contribution: 0,
    skyWeight: 0,
    groundWeight: 0
  }));
  let contributionTotal = 0;

  if (result.contributions) {
    for (const parts of result.contributions) {
      for (const part of parts ?? []) {
        const source = sources[part.index];
        if (!source) continue;
        source.pixels += 1;
        source.weight += part.weight;
        source.contribution += part.weight;
        contributionTotal += part.weight;
        if (part.role === 'sky') source.skyWeight += part.weight;
        if (part.role === 'ground') source.groundWeight += part.weight;
      }
    }
  }

  const coloredPoints = result.effectivePoints ?? 0;
  const unresolved = result.status === 'ready' ? run.size - excludedHot - coloredPoints : null;
  return {
    mode: 'ground-weighted',
    coloredPoints,
    emptyPoints: unresolved,
    unresolved,
    contributionTotal,
    ground: result.ground ? compactGround(result.ground) : null,
    roles: result.roles?.map(role => ({
      id: role.id,
      issue: role.issue,
      skyLevel: role.sky,
      override: role.override,
      included: role.included,
      sky: role.skyRole,
      ground: role.groundRole
    })) ?? null,
    sources
  };
}

export function summarize(run, result) {
  const sources = run.corrected.map(f => ({ id: f.id, pixels: 0 }));
  const excluded = run.hot.reduce((sum, value) => sum + value, 0);

  if (result.mode === 'ground-weighted') {
    return {
      dimensions: [run.width, run.height],
      reference: run.reference,
      darkCount: run.darkCount,
      removedHotPixels: excluded,
      status: result.status,
      ...weightedSummary(run, result, excluded),
      frames: result.verdict
    };
  }

  for (const index of result.source ?? []) if (index >= 0) sources[index].pixels++;
  const unresolved = result.status === 'ready' ? run.size - excluded - sources.reduce((sum, entry) => sum + entry.pixels, 0) : null;
  return {
    dimensions: [run.width, run.height],
    reference: run.reference,
    darkCount: run.darkCount,
    removedHotPixels: excluded,
    unresolved,
    status: result.status,
    frames: result.verdict,
    sources
  };
}
