import { winner } from './choose.js';
import { resolveRoleVerdicts } from './roles.js';

function dominates(candidate, other) {
  return candidate.effectivePoints >= other.effectivePoints &&
    candidate.groundWeight >= other.groundWeight &&
    (candidate.effectivePoints > other.effectivePoints || candidate.groundWeight > other.groundWeight);
}

export function evaluateGroundCandidate(frame, run, weights, skySource) {
  let effectivePoints = 0;
  let groundWeight = 0;
  let suppliedGroundPoints = 0;
  const coverage = [];

  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    const weight = weights[p];

    if (weight === 0) {
      if (skySource[p] >= 0) effectivePoints++;
      continue;
    }

    // 选定地景原片后，该帧在热点或本像素截断处仍不能供应地景。
    if (frame.clip[p]) continue;
    if (weight < 1 && skySource[p] < 0) continue;

    effectivePoints++;
    groundWeight += weight;
    suppliedGroundPoints++;
    coverage.push({ x: p % run.width, y: Math.floor(p / run.width), weight });
  }

  return {
    order: frame.order,
    id: frame.id,
    effectivePoints,
    groundWeight,
    suppliedGroundPoints,
    coverage
  };
}

export function selectGroundCandidate(evaluations, explicitId = null) {
  if (!evaluations.length) return null;

  if (explicitId !== null && explicitId !== undefined) {
    const candidate = evaluations.find(item => item.id === explicitId || item.order === explicitId);
    if (!candidate) throw Error('指定的地景候选不在本次地景资格范围内');
    return { candidate, frontier: evaluations.map(item => item.order), dominated: [], explicit: true };
  }

  const dominated = new Set();
  for (const candidate of evaluations) {
    for (const other of evaluations) {
      if (candidate !== other && dominates(candidate, other)) dominated.add(other.order);
    }
  }

  // 被另一张候选在两项指标上同时不劣化且至少一项改善的原片不得入选。
  // 剩余 Pareto 候选保持固定帧顺序，与原合成“同亮取较早帧”的确定性一致。
  const frontier = evaluations.filter(item => !dominated.has(item.order));
  const candidate = frontier.reduce((earliest, item) => item.order < earliest.order ? item : earliest, frontier[0]);
  return {
    candidate,
    frontier: frontier.map(item => item.order),
    dominated: [...dominated].sort((a, b) => a - b),
    explicit: false
  };
}

export function composeGround(run, settings, verdict, weights) {
  const roles = resolveRoleVerdicts(verdict, settings);
  const skyFrames = run.corrected.filter((_, index) => roles[index].skyRole.included);
  const groundFrames = run.corrected.filter((_, index) => roles[index].groundRole.included);

  if (skyFrames.length === 0 && groundFrames.length === 0) {
    return { status: 'empty', mode: 'ground-weighted', verdict, roles, weights, ground: null };
  }

  const skySource = new Int16Array(run.size).fill(-1);
  const groundSource = new Int16Array(run.size).fill(-1);
  const skyEligible = new Uint8Array(run.size);
  const groundEligible = new Uint8Array(run.size);
  const missingSky = new Uint8Array(run.size);
  const missingGround = new Uint8Array(run.size);
  const rgb = new Float32Array(run.size * 3);
  const source = new Int16Array(run.size).fill(-1);
  const contributions = new Array(run.size).fill(null);

  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    const selectedSky = winner(skyFrames, p);
    skyEligible[p] = selectedSky.eligible;
    if (selectedSky.chosen) skySource[p] = selectedSky.chosen.order;

    for (const frame of groundFrames) {
      if (!frame.clip[p]) groundEligible[p]++;
    }
  }

  const candidates = groundFrames.map(frame => evaluateGroundCandidate(frame, run, weights, skySource));
  const explicitId = settings.groundCandidateId ?? settings.ground?.candidateId ?? settings.ground?.selectedId ?? null;
  const selection = selectGroundCandidate(candidates, explicitId);
  const selectedFrame = selection ? run.corrected[selection.candidate.order] : null;

  let effectivePoints = 0;
  let groundWeightTotal = 0;

  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    const weight = weights[p];
    const skyIndex = skySource[p];
    const groundReady = Boolean(selectedFrame && !selectedFrame.clip[p]);
    const groundIndex = groundReady ? selectedFrame.order : -1;
    groundSource[p] = groundIndex;

    if (weight === 0) {
      if (skyIndex < 0) {
        missingSky[p] = 1;
        continue;
      }
      const frame = run.corrected[skyIndex];
      for (let c = 0; c < 3; c++) rgb[p * 3 + c] = frame.rgb[p * 3 + c];
      source[p] = skyIndex;
      contributions[p] = [{ index: skyIndex, role: 'sky', weight: 1 }];
      effectivePoints++;
      continue;
    }

    if (weight === 1) {
      if (!groundReady) {
        missingGround[p] = 1;
        continue;
      }
      for (let c = 0; c < 3; c++) rgb[p * 3 + c] = selectedFrame.rgb[p * 3 + c];
      source[p] = groundIndex;
      contributions[p] = [{ index: groundIndex, role: 'ground', weight: 1 }];
      effectivePoints++;
      groundWeightTotal += 1;
      continue;
    }

    if (skyIndex < 0) missingSky[p] = 1;
    if (!groundReady) missingGround[p] = 1;
    if (skyIndex < 0 || !groundReady) continue;

    const skyFrame = run.corrected[skyIndex];
    const skyWeight = 1 - weight;
    const groundWeightValue = weight;
    for (let c = 0; c < 3; c++) {
      rgb[p * 3 + c] = skyWeight * skyFrame.rgb[p * 3 + c] +
        groundWeightValue * selectedFrame.rgb[p * 3 + c];
    }
    source[p] = skyIndex;
    contributions[p] = [
      { index: skyIndex, role: 'sky', weight: skyWeight },
      { index: groundIndex, role: 'ground', weight: groundWeightValue }
    ];
    effectivePoints++;
    groundWeightTotal += groundWeightValue;
  }

  return {
    status: 'ready',
    mode: 'ground-weighted',
    rgb,
    source,
    coverage: skyEligible,
    verdict,
    roles,
    weights,
    skySource,
    groundSource,
    skyEligible,
    groundEligible,
    missingSky,
    missingGround,
    contributions,
    effectivePoints,
    groundWeightTotal,
    ground: selection ? {
      selectedOrder: selection.candidate.order,
      selectedId: selection.candidate.id,
      frontier: selection.frontier,
      dominated: selection.dominated,
      explicit: selection.explicit,
      candidates
    } : null
  };
}
