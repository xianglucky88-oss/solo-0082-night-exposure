import { createRun } from './run.js';
import { compose } from './compose.js';
import { inspect } from './inspect.js';
import { summarize } from './report.js';
import { selectGroundCandidate } from './ground.js';
import { provenanceContributions } from './provenance.js';

export const GROUND_CASE = {
  width: 16,
  height: 12,
  common: { x: 2, y: 8, weight: 1 },
  pureGround: { x: 3, y: 8, weight: 1 },
  transitionOne: { x: 8, y: 5, weight: 0.4 },
  transitionTwo: { x: 9, y: 5, weight: 0.4 },
  transitionOnlyGround: { x: 10, y: 5, weight: 0.5 }
};

const pointIndex = (width, point) => point.y * width + point.x;

function rgbaCanvas(width, height, paint) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      rgba.set([...paint(x, y, p), 255], p * 4);
    }
  }
  return rgba;
}

function solid(width, height, color) {
  return rgbaCanvas(width, height, () => color);
}

function setPixel(rgba, width, point, color) {
  const at = pointIndex(width, point) * 4;
  rgba.set(color, at);
  rgba[at + 3] = 255;
}

export function groundCaseWeights() {
  const weights = new Float64Array(GROUND_CASE.width * GROUND_CASE.height);
  for (const key of ['common', 'pureGround', 'transitionOne', 'transitionTwo', 'transitionOnlyGround']) {
    const point = GROUND_CASE[key];
    weights[pointIndex(GROUND_CASE.width, point)] = point.weight;
  }
  return weights;
}

export function createGroundInput({ removePureSkySource = false } = {}) {
  const { width, height } = GROUND_CASE;
  const baseSky = [18, 28, 52];

  const groundA = rgbaCanvas(width, height, () => baseSky);
  setPixel(groundA, width, GROUND_CASE.common, [126, 72, 34]);
  setPixel(groundA, width, GROUND_CASE.pureGround, [188, 112, 52]);
  setPixel(groundA, width, GROUND_CASE.transitionOnlyGround, [150, 92, 42]);
  // A 不覆盖两处 0.4 过渡点：这些像素按原裁切规则无效。
  setPixel(groundA, width, GROUND_CASE.transitionOne, [255, 255, 255]);
  setPixel(groundA, width, GROUND_CASE.transitionTwo, [255, 255, 255]);

  const groundB = rgbaCanvas(width, height, () => baseSky);
  setPixel(groundB, width, GROUND_CASE.common, [112, 82, 42]);
  setPixel(groundB, width, GROUND_CASE.transitionOne, [164, 102, 46]);
  setPixel(groundB, width, GROUND_CASE.transitionTwo, [174, 108, 50]);
  setPixel(groundB, width, GROUND_CASE.pureGround, [255, 255, 255]);
  setPixel(groundB, width, GROUND_CASE.transitionOnlyGround, [255, 255, 255]);

  const skyMain = rgbaCanvas(width, height, () => baseSky);
  // 第三个过渡点没有任何有效天空来源。
  setPixel(skyMain, width, GROUND_CASE.transitionOnlyGround, [255, 255, 255]);
  if (removePureSkySource) setPixel(skyMain, width, GROUND_CASE.pureGround, [255, 255, 255]);

  return {
    width,
    height,
    reference: 6,
    frames: [
      { id: '地景 A', exposure: 6, rgba: groundA },
      { id: '地景 B', exposure: 6, rgba: groundB },
      { id: '天空主帧', exposure: 6, rgba: skyMain }
    ],
    dark: []
  };
}

export function groundCaseSettings({ weights = groundCaseWeights() } = {}) {
  return {
    threshold: 0.09,
    overrides: new Map(),
    weights,
    skyRoles: new Map([['地景 A', 'exclude'], ['地景 B', 'exclude']]),
    groundRoles: new Map([
      ['地景 A', 'include'],
      ['地景 B', 'include'],
      ['天空主帧', 'exclude']
    ])
  };
}

export function groundCaseBrowserState() {
  const settings = groundCaseSettings();
  return {
    input: createGroundInput(),
    weights: settings.weights,
    wholeOverrides: settings.overrides,
    skyRoles: settings.skyRoles,
    groundRoles: settings.groundRoles
  };
}

function assert(condition, message) {
  if (!condition) throw Error(`地景核对失败：${message}`);
}

function closeEnough(actual, expected, tolerance = 1e-5) {
  return Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance;
}

function pointEvidence(run, result, point) {
  return inspect(run, result, point.x, point.y);
}

function verifyQualityRoleRules(checks) {
  const run = createRun({
    width: 8,
    height: 8,
    reference: 6,
    frames: [
      { id: '正常天空', exposure: 6, rgba: solid(8, 8, [20, 30, 50]) },
      { id: '过亮天空', exposure: 6, rgba: solid(8, 8, [220, 225, 235]) },
      { id: '大面积裁切', exposure: 6, rgba: solid(8, 8, [255, 255, 255]) }
    ],
    dark: []
  });
  const result = compose(run, { threshold: 0.09, overrides: new Map(), weights: new Float32Array(64) });
  const byId = new Map(result.roles.map(role => [role.id, role]));
  const bright = byId.get('过亮天空');
  const clipped = byId.get('大面积裁切');

  assert(bright.issue === 'bright-sky', '亮天空应仍被原质量裁决标记');
  assert(bright.skyRole.included === false, '未手动决定的天空原片仍应排除过亮天空');
  assert(bright.groundRole.included === true, '地景候选应跳过天空亮度门槛');
  assert(clipped.issue === 'clipped', '大面积饱和规则应保留');
  assert(clipped.skyRole.included === false && clipped.groundRole.included === false, '大面积裁切应同时排除两侧自动资格');
  checks.push({ name: '质量规则按角色分流', passed: true });
}

function verifyHotRule(checks) {
  const width = 8;
  const light = rgbaCanvas(width, 8, () => [20, 30, 50]);
  setPixel(light, width, { x: 2, y: 2 }, [120, 80, 40]);
  const dark = rgbaCanvas(width, 8, () => [6, 7, 8]);
  setPixel(dark, width, { x: 1, y: 1 }, [255, 255, 255]);

  const run = createRun({
    width,
    height: 8,
    reference: 6,
    frames: [{ id: '唯一曝光', exposure: 6, rgba: light }],
    dark: [{ id: '暗场', exposure: 6, rgba: dark }]
  });
  const weights = new Float64Array(64);
  weights[pointIndex(width, { x: 1, y: 1 })] = 1;
  weights[pointIndex(width, { x: 2, y: 2 })] = 1;

  const result = compose(run, { threshold: 0.09, overrides: new Map(), weights });
  assert(run.hot[pointIndex(width, { x: 1, y: 1 })] === 1, '暗场中值应建立热点掩膜');
  const hotPoint = inspect(run, result, 1, 1);
  assert(hotPoint.hot && !hotPoint.colored && hotPoint.mix.length === 0, '热点必须按原规则排除，不参与权重混合');
  const groundPoint = inspect(run, result, 2, 2);
  assert(groundPoint.colored && groundPoint.mix.length === 1 &&
    groundPoint.mix[0].role === 'ground' && groundPoint.mix[0].id === '唯一曝光',
    '非热点权重 1 地景应正常出片');
  const report = summarize(run, result);
  assert(report.removedHotPixels === 1 && report.coloredPoints === 63 && report.emptyPoints === 0,
    '热点应单独计数，不应被误报为缺侧空点');
  checks.push({ name: '热点按原有效性规则排除', passed: true });
}

function verifySelectionRule(checks) {
  const tradeoff = [
    { order: 0, id: '高权重少点', effectivePoints: 2, groundWeight: 2 },
    { order: 1, id: '多点低权重', effectivePoints: 3, groundWeight: 1.8 }
  ];
  const tradeoffSelection = selectGroundCandidate(tradeoff);
  assert(tradeoffSelection.candidate.id === '高权重少点', '互不支配的候选应按固定帧顺序选择较早者');
  assert(tradeoffSelection.dominated.length === 0, '互不支配的候选都不应被判为被超过');

  const dominated = [
    { order: 0, id: '被超过原片', effectivePoints: 2, groundWeight: 1 },
    { order: 1, id: '支配原片', effectivePoints: 3, groundWeight: 1.5 }
  ];
  const dominatedSelection = selectGroundCandidate(dominated);
  assert(dominatedSelection.candidate.id === '支配原片', '支配候选应替换被超过原片');
  assert(dominatedSelection.dominated.includes(0), '被支配原片应记录为不可选');
  checks.push({ name: '候选支配与确定性选择', passed: true });
}

export function verifyGroundCase() {
  const checks = [];
  const input = createGroundInput();
  const run = createRun(input);
  const settings = groundCaseSettings();
  const result = compose(run, settings);

  const a = run.corrected[0];
  const b = run.corrected[1];
  const sky = run.corrected[2];
  const cp = pointIndex(run.width, GROUND_CASE.common);
  const gp = pointIndex(run.width, GROUND_CASE.pureGround);
  const q1 = pointIndex(run.width, GROUND_CASE.transitionOne);
  const q2 = pointIndex(run.width, GROUND_CASE.transitionTwo);
  const q3 = pointIndex(run.width, GROUND_CASE.transitionOnlyGround);

  assert(result.status === 'ready' && result.mode === 'ground-weighted', '权重模式应产生加权合成结果');
  assert(!run.hot[cp] && !run.hot[gp] && !run.hot[q1] && !run.hot[q2] && !run.hot[q3], '核对样例不应有热点');

  const candidates = new Map(result.ground.candidates.map(candidate => [candidate.id, candidate]));
  const aMetric = candidates.get(a.id);
  const bMetric = candidates.get(b.id);

  assert(!a.clip[cp] && !b.clip[cp], '两张地景候选都应供应共同地景点');
  assert(aMetric.suppliedGroundPoints >= 2 && bMetric.suppliedGroundPoints >= 1, '两张候选都应能供应共同地景');
  assert(!a.clip[gp] && b.clip[gp], 'A 应额外覆盖纯地景点，B 在该点裁切无效');
  assert(aMetric.coverage.some(item => item.x === GROUND_CASE.pureGround.x && item.y === GROUND_CASE.pureGround.y),
    'A 的候选评估应包含额外纯地景点');

  assert(a.clip[q1] && a.clip[q2], 'A 不应覆盖两处 0.4 过渡点');
  assert(!b.clip[q1] && !b.clip[q2], 'B 应覆盖两处 0.4 过渡点');
  assert(!sky.clip[q1] && !sky.clip[q2], '两处过渡点应有有效天空来源');
  assert(result.skySource[q1] === sky.order && result.skySource[q2] === sky.order, '两处过渡点天空应逐点选到天空主帧');
  assert(bMetric.coverage.filter(item => closeEnough(item.weight, 0.4, 1e-6)).length === 2, 'B 应额外覆盖两个权重 0.4 的过渡点');
  checks.push({ name: '两张候选的共同地景与额外覆盖', passed: true, detail: {
    common: { A: !a.clip[cp], B: !b.clip[cp] },
    A_only_pure_ground: true,
    B_extra_transitions: [GROUND_CASE.transitionOne, GROUND_CASE.transitionTwo]
  } });

  assert(result.ground.selectedId === a.id, '按不被支配且最早帧规则应选择地景 A');
  assert(result.ground.dominated.length === 0, 'A、B 指标互有取舍，均不构成支配');
  const commonEvidence = pointEvidence(run, result, GROUND_CASE.common);
  const pureEvidence = pointEvidence(run, result, GROUND_CASE.pureGround);
  assert(commonEvidence.colored && commonEvidence.mix.length === 1 && commonEvidence.mix[0].role === 'ground',
    '权重 1 的共同地景应只按地景出片');
  assert(pureEvidence.colored && pureEvidence.mix[0].id === a.id, 'A 的纯地景点应按 A 出片');

  const q1EvidenceDefault = pointEvidence(run, result, GROUND_CASE.transitionOne);
  const q3Evidence = pointEvidence(run, result, GROUND_CASE.transitionOnlyGround);
  assert(!q1EvidenceDefault.colored && q1EvidenceDefault.missing.includes('ground'),
    '默认选 A 时，A 未覆盖的过渡点不得借 B 补洞');
  assert(!q3Evidence.colored && q3Evidence.missing.includes('sky') && q3Evidence.groundAvailable?.id === a.id,
    '只有地景、没有天空的中间权重点应留空并报告缺天空');
  checks.push({ name: '缺侧留空且不借另一地景补洞', passed: true });

  // 显式按 B 取材时，两处 0.4 过渡点必须是 0.6 天空 + 0.4 地景的线性混合。
  const bResult = compose(run, { ...settings, groundCandidateId: b.id });
  const q1B = pointEvidence(run, bResult, GROUND_CASE.transitionOne);
  const q2B = pointEvidence(run, bResult, GROUND_CASE.transitionTwo);
  for (const [evidence, p] of [[q1B, q1], [q2B, q2]]) {
    assert(evidence.colored && evidence.mix.length === 2, 'B 过渡点应有天空和地景两个实际来源');
    const skyPart = evidence.mix.find(part => part.role === 'sky');
    const groundPart = evidence.mix.find(part => part.role === 'ground');
    assert(skyPart?.id === sky.id && closeEnough(skyPart.weight, 0.6), '过渡点天空贡献应为 0.6');
    assert(groundPart?.id === b.id && closeEnough(groundPart.weight, 0.4), '过渡点地景贡献应为 0.4');
    for (let c = 0; c < 3; c++) {
      const expected = 0.6 * sky.rgb[p * 3 + c] + 0.4 * b.rgb[p * 3 + c];
      assert(closeEnough(bResult.rgb[p * 3 + c], expected, 1e-6), '中间权重应在线性域混合');
    }
    const pixelWeightSum = evidence.mix.reduce((sum, part) => sum + part.weight, 0);
    assert(closeEnough(pixelWeightSum, 1, 1e-9), '每个完整像素的实际贡献系数合计应为 1');
  }
  const gaB = pointEvidence(run, bResult, GROUND_CASE.pureGround);
  assert(!gaB.colored && gaB.missing.includes('ground'), 'B 在纯地景点裁切时，权重 1 也应留空');
  const sourcePixels = provenanceContributions(bResult.contributions);
  assert(sourcePixels.length === run.size * 4, '来源图应与本次加权取材像素数一致');
  checks.push({ name: 'B 候选的 0.4 过渡线性混合与来源图', passed: true });

  // 去掉纯地景位置的天空来源：权重 1 不要求天空，地景仍应正常出片。
  const removedInput = createGroundInput({ removePureSkySource: true });
  const removedRun = createRun(removedInput);
  const removedResult = compose(removedRun, groundCaseSettings());
  const removedPure = pointEvidence(removedRun, removedResult, GROUND_CASE.pureGround);
  assert(removedRun.corrected[sky.order].clip[gp] === 1, '样例应确实去掉纯地景位置的天空来源');
  assert(removedResult.skySource[gp] === -1, '该纯地景位置不应再有天空选片');
  assert(removedPure.colored && removedPure.mix.length === 1 &&
    removedPure.mix[0].role === 'ground' && removedPure.mix[0].id === a.id,
    '去掉天空来源后，权重 1 的纯地景仍应按 A 出片');
  const removedQ3 = pointEvidence(removedRun, removedResult, GROUND_CASE.transitionOnlyGround);
  assert(!removedQ3.colored && removedQ3.missing.includes('sky'), '另一个只有地景的过渡点仍应空');
  checks.push({ name: '纯地景去天空后仍出片、无天空过渡仍空', passed: true });

  // 旧的整张跳过对两侧同时生效。
  const wholeSkipped = compose(run, { ...settings, overrides: new Map([[a.id, false]]) });
  const skippedRoleA = wholeSkipped.roles[0];
  assert(skippedRoleA.skyRole.included === false && skippedRoleA.groundRole.included === false,
    '整张手动跳过必须同时排除天空和地景');
  assert(!wholeSkipped.ground.candidates.some(candidate => candidate.id === a.id), '整张跳过的帧不得成为地景候选');
  assert(wholeSkipped.ground.selectedId === b.id, '排除 A 后应在剩余地景候选中选择 B');
  const skippedReport = summarize(run, wholeSkipped);
  assert(skippedReport.sources[0].weight === 0, '整张跳过帧不应有实际权重贡献');
  checks.push({ name: '整张跳过同时作用两侧', passed: true });

  // 只排除地景一侧：A 仍可作为天空逐点选片。
  const groundOnlyExcluded = compose(run, {
    threshold: settings.threshold,
    overrides: new Map(),
    weights: settings.weights,
    skyRoles: new Map(),
    groundRoles: new Map([[a.id, 'exclude'], [b.id, 'include'], [sky.id, 'exclude']])
  });
  assert(!groundOnlyExcluded.ground.candidates.some(candidate => candidate.id === a.id), 'A 应被排除出地景资格');
  assert(groundOnlyExcluded.skySource[0] === a.order, '只排除地景不应影响 A 的天空选片');
  const groundExcludedReport = summarize(run, groundOnlyExcluded);
  assert(groundExcludedReport.sources[a.order].skyWeight > 0 && groundExcludedReport.sources[a.order].groundWeight === 0,
    'A 的来源汇总应只有天空贡献');
  checks.push({ name: '仅排除地景不影响天空', passed: true });

  // 只排除天空一侧：A 仍被选为唯一地景并在纯地景点贡献。
  const skyOnlyExcluded = compose(run, {
    threshold: settings.threshold,
    overrides: new Map(),
    weights: settings.weights,
    skyRoles: new Map([[a.id, 'exclude']]),
    groundRoles: settings.groundRoles
  });
  assert(skyOnlyExcluded.ground.selectedId === a.id, '只排除天空不应影响 A 的地景选择');
  assert(Array.from(skyOnlyExcluded.skySource).every(index => index !== a.order), 'A 不应再出现在天空选片中');
  const skyExcludedPure = pointEvidence(run, skyOnlyExcluded, GROUND_CASE.pureGround);
  assert(skyExcludedPure.colored && skyExcludedPure.mix.some(part => part.role === 'ground' && part.id === a.id),
    '只排除天空后 A 的地景贡献应保留');
  checks.push({ name: '仅排除天空不影响地景', passed: true });

  verifyQualityRoleRules(checks);
  verifyHotRule(checks);
  verifySelectionRule(checks);

  const report = summarize(run, result);
  const sourceWeightSum = report.sources.reduce((sum, source) => sum + source.weight, 0);
  assert(closeEnough(sourceWeightSum, report.coloredPoints, 1e-6),
    '来源汇总实际权重合计应等于完整着色点数，空点贡献为零');
  assert(report.contributionTotal === sourceWeightSum, '报告贡献合计应与来源汇总一致');

  return {
    ok: true,
    checks,
    selectedGround: report.ground.selectedId,
    candidateMetrics: report.ground.candidates,
    defaultPoints: {
      common: commonEvidence,
      pureGround: pureEvidence,
      transitionOne: q1EvidenceDefault,
      transitionTwo: pointEvidence(run, result, GROUND_CASE.transitionTwo),
      transitionOnlyGround: q3Evidence
    },
    bCandidateTransitions: {
      transitionOne: q1B,
      transitionTwo: q2B
    },
    afterRemovingPureSkySource: {
      pureGround: removedPure,
      transitionOnlyGround: removedQ3
    },
    sourceSummary: report.sources,
    totals: {
      coloredPoints: report.coloredPoints,
      emptyPoints: report.emptyPoints,
      contributionTotal: report.contributionTotal,
      sourceWeightSum
    }
  };
}
