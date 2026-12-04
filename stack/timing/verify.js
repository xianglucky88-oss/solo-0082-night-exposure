// 计时档的核对与自检：
//   1) 两张时间重叠的测量片联合 → 唯一相容解释就是真实 (40,90)；
//   2) 同一像素在时间格两侧收到星光，且在 A 中被裁切、在 B 中有效；
//   3) 移除 B 后 A 单独容许多个起止，范围变宽，无证据格仍为缺测；
//   4) 无掩星仍相容时不得出现“必然熄灭”格；
//   5) 读数恰等于误差边界算相容；
//   6) 无有效观测 → 只报缺测；有观测无解释 → 测量不一致；
//   7) 解析积分与独立细采样一致，手算单像素核一致；
//   8) 结果报告可 JSON 序列化，候选审计含坐标/测量值/预测值/误差限。
import { buildNarrativeFixture } from './fixture.js';
import { extractSheet } from './extract.js';
import { analyzeTiming, auditCandidate, timingReport } from './analyze.js';
import { timeGrid } from './grid.js';
import { buildPieces, weightedTime, sampledWeightedTime } from './track.js';

function check(checks, name, condition, detail) {
  checks.push({ name, ok: Boolean(condition), detail: detail ?? null });
}

function plainSheet(overrides) {
  const track = [{ t: 0, x: 1, y: 1 }, { t: 10, x: 3, y: 1 }];
  return {
    id: overrides?.id ?? 'plain', status: 'measured', open: 0, close: 10, exposure: 10,
    flux: 1, error: 0.5, track, pieces: buildPieces(track),
    pixels: [{ x: 2, y: 1, value: 0.5 }], ...overrides,
  };
}

export function runTimingVerification() {
  const checks = [];
  const fx = buildNarrativeFixture();
  const A = extractSheet(fx.run, fx.configA);
  const B = extractSheet(fx.run, fx.configB);

  check(checks, '两张测量片均成功提取且含有效星迹像素',
    A.status === 'measured' && B.status === 'measured' && A.pixels.length > 10 && B.pixels.length > 10,
    { A: A.pixels.length, B: B.pixels.length, skyA: A.skyMedian, skyB: B.skyMedian });
  check(checks, '天空窗中位亮度为有限值', Number.isFinite(A.skyMedian) && Number.isFinite(B.skyMedian),
    { A: A.skyMedian, B: B.skyMedian });
  check(checks, '两张测量片曝光时间在同一外部时钟上重叠',
    fx.configA.open < 30 + 75 && 30 < fx.configA.open + 85,
    { A: [15, 100], B: [30, 105], overlap: [30, 100] });

  // --- 手算核：路径 (1,1)→(3,1)，像素 (2,1) 的权重时间积分应为 5s，两格各 2.5s。
  const handPieces = buildPieces([{ t: 0, x: 1, y: 1 }, { t: 10, x: 3, y: 1 }]);
  const kHand = weightedTime(handPieces, 2, 1, 0, 10);
  const kHand0 = weightedTime(handPieces, 2, 1, 0, 5);
  const kHand1 = weightedTime(handPieces, 2, 1, 5, 10);
  check(checks, '双线性核解析积分与手算一致（K=5，格各 2.5）',
    Math.abs(kHand - 5) < 1e-9 && Math.abs(kHand0 - 2.5) < 1e-9 && Math.abs(kHand1 - 2.5) < 1e-9,
    { kHand, kHand0, kHand1 });

  // --- 解析积分 vs 独立细采样（样片全部片的抽样像素）。
  let maxKernelErr = 0;
  for (const sheet of [A, B]) {
    for (const pixel of sheet.pixels.slice(0, 30)) {
      const sampled = sampledWeightedTime(sheet.track, pixel.x, pixel.y, sheet.open, sheet.close, 0.01);
      maxKernelErr = Math.max(maxKernelErr, Math.abs(pixel.kfull - sampled));
    }
  }
  check(checks, '解析权重积分与细中点采样吻合（<1e-3 s）', maxKernelErr < 1e-3, { maxKernelErr });

  // --- 画外份额丢弃：轨迹从画幅左缘外进入，帧内全部像素核之和 = 实际收到的加权时间 2.5s，
  //     而曝光时长 3s 中另有 0.5s 的双线性份额落在画外被丢弃，不得重分配给帧内像素。
  const edgeTrack = [{ t: 0, x: -1, y: 0.5 }, { t: 3, x: 2, y: 0.5 }];
  const edgePieces = buildPieces(edgeTrack);
  let inFrameKernelSum = 0;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) inFrameKernelSum += weightedTime(edgePieces, x, y, 0, 3);
  check(checks, '落到画外的双线性份额丢弃且不重归一（帧内核和=2.5s，非3s）',
    Math.abs(inFrameKernelSum - 2.5) < 1e-8, { inFrameKernelSum });

  // --- 多段折线（含折点）的解析积分与采样一致。
  const kinkTrack = [{ t: 0, x: 10, y: 10 }, { t: 5, x: 20, y: 12 }, { t: 10, x: 20, y: 20 }];
  const kinkPieces = buildPieces(kinkTrack);
  const kinkAna = weightedTime(kinkPieces, 15, 14, 0, 10);
  const kinkSam = sampledWeightedTime(kinkTrack, 15, 14, 0, 10, 0.005);
  check(checks, '多段带时刻折线的核积分与采样吻合', Math.abs(kinkAna - kinkSam) < 1e-3, { kinkAna, kinkSam });

  // --- 256 格上限与分格校验。
  const g256 = timeGrid(0, 10, 256);
  let gridCapOk = g256.count === 256 && g256.boundaries.length === 257;
  try { timeGrid(0, 10, 257); gridCapOk = false; } catch { /* 期望抛错 */ }
  const grid256Case = analyzeTiming({ windowStart: 0, windowEnd: 10, cellCount: 256, sheets: [plainSheet()] });
  check(checks, '时间窗至多等分 256 格且枚举可完成', gridCapOk && grid256Case.cells.length === 256 && grid256Case.status === 'ok',
    { count: g256.count, status: grid256Case.status, candidates: grid256Case.candidateCount });

  // --- 天空扣除后的负值照常参与比较。
  const negativeCase = analyzeTiming({
    windowStart: 0, windowEnd: 10, cellCount: 2,
    sheets: [plainSheet({ error: 0.05, pixels: [{ x: 2, y: 1, value: -0.01 }] })],
  });
  const negativeAudit = auditCandidate(negativeCase, 0, 10);
  const negativeRow = negativeAudit.sheets[0].pixels[0];
  check(checks, '天空扣除后的负测量值参与比较且小残差相容',
    negativeCase.status === 'ok' && negativeAudit.compatible === true && negativeRow.measured === -0.01 && negativeRow.ok,
    negativeRow);

  // --- 暗场热像素即使几何上收到权重也不作测量。
  const hotP = 86 * fx.run.width + 53;
  const hotInA = A.pixels.some(p => p.x === 53 && p.y === 86);
  const hotInB = B.pixels.some(p => p.x === 53 && p.y === 86);
  const hotKernel = weightedTime(A.pieces, 53, 86, A.open, A.close);
  check(checks, '暗场热像素 (53,86) 被排除但几何核确实为正',
    fx.run.hot[hotP] === 1 && hotKernel > 0 && !hotInA && !hotInB,
    { hotP, hotKernel, hotInA, hotInB });

  // --- 天空窗无有效像素的片整片刻出（端到端 extract）。
  const noSkySheet = extractSheet(fx.run, { ...fx.configA, sky: { x: 150, y: 20, width: 1, height: 1 } });
  const withNoSky = analyzeTiming({ windowStart: fx.grid.start, windowEnd: fx.grid.end, cellCount: fx.grid.count, sheets: [noSkySheet, B] });
  check(checks, '天空窗无有效像素的片不作测量，其余片仍可分析',
    noSkySheet.status === 'no-sky' && withNoSky.measuredSheetCount === 1 && withNoSky.validPixelCount === B.pixels.length && withNoSky.status === 'ok',
    { noSky: noSkySheet.status, measured: withNoSky.measuredSheetCount, valid: withNoSky.validPixelCount });

  const gridInput = { windowStart: fx.grid.start, windowEnd: fx.grid.end, cellCount: fx.grid.count };
  const both = analyzeTiming({ ...gridInput, sheets: [A, B] });
  const onlyA = analyzeTiming({ ...gridInput, sheets: [A] });

  // --- 两片联合：唯一真实候选。
  check(checks, '两片联合状态为 ok', both.status === 'ok', { status: both.status });
  check(checks, '两片联合排除无掩星', both.noOccultation?.compatible === false, both.noOccultation);
  check(checks, '两片联合只保留真实候选 (i=5,j=15) = [40,90]',
    both.candidateCount === 1 && both.candidates[0].i === 5 && both.candidates[0].j === 15
      && both.candidates[0].start === 40 && both.candidates[0].end === 90,
    both.candidates);
  check(checks, '两片联合相容起止极值唯一且等于真值',
    both.extrema.start.earliest.time === 40 && both.extrema.start.latest.time === 40
      && both.extrema.end.earliest.time === 90 && both.extrema.end.latest.time === 90,
    both.extrema);
  const expectedBothLabels = ['bright', 'bright', 'bright', 'bright', 'bright',
    'extinct', 'extinct', 'extinct', 'extinct', 'extinct', 'extinct', 'extinct', 'extinct', 'extinct', 'extinct',
    'bright', 'bright', 'bright'];
  check(checks, '两片联合时间格标签：5–14 必然熄灭，其余全亮且全部有证据',
    both.cells.length === 18 && both.cells.every((c, k) => c.label === expectedBothLabels[k] && c.evidence),
    both.cells.map(c => `${c.index}:${c.label}`));

  // --- 候选审计：真实候选逐像素核对。
  const auditTruth = auditCandidate(both, 40, 90);
  const truthRows = auditTruth.sheets.flatMap(s => s.pixels);
  check(checks, '真实候选审计相容且逐像素满足误差限',
    auditTruth.compatible === true && truthRows.every(r => r.ok && r.residual <= r.error + 1e-12)
      && auditTruth.maxResidual <= 0.02,
    { maxResidual: auditTruth.maxResidual, rows: truthRows.length });
  check(checks, '审计行定位到原片坐标并带测量值/预测值/误差限',
    truthRows.every(r => Number.isInteger(r.x) && Number.isInteger(r.y) && r.x >= 0 && r.x < 160 && r.y >= 0 && r.y < 120
      && Number.isFinite(r.measured) && Number.isFinite(r.predicted) && Number.isFinite(r.error)
      && Number.isFinite(r.residual)),
    truthRows.slice(0, 3));

  // --- 指定一个被排除的起止 (35,90)：审计给出失败像素。
  const auditRejectedStart = auditCandidate(both, 35, 90);
  const rejectedRows = auditRejectedStart.sheets.flatMap(s => s.pixels.map(r => ({ ...r, sheetId: s.id })));
  const failing = rejectedRows.filter(r => !r.ok);
  check(checks, '排除候选 (35,90) 的审计定位到超差像素',
    auditRejectedStart.compatible === false && failing.length > 0
      && failing.every(r => r.residual > r.error)
      && failing.some(r => r.sheetId === B.id && r.x === 43 && r.y === 91),
    { maxResidual: auditRejectedStart.maxResidual, worst: auditRejectedStart.worst,
      firstFailing: failing.slice(0, 4).map(r => ({ sheet: r.sheetId, x: r.x, y: r.y, measured: r.measured, predicted: r.predicted, error: r.error, residual: r.residual })) });

  // 任意非格边界时刻也能直接核对。
  const auditArbitrary = auditCandidate(both, 40, 87.5);
  check(checks, '任意时刻起止（不落在格边界）也可审计',
    auditArbitrary.gridAligned === false && Array.isArray(auditArbitrary.sheets) && auditArbitrary.sheets.length === 2,
    { start: 40, end: 87.5, compatible: auditArbitrary.compatible });

  // --- 同一像素在时间格两侧收光，且 A 裁切 / B 有效。
  const Bobs = both._measured.find(s => s.id === B.id);
  const Aobs = both._measured.find(s => s.id === A.id);
  const straddleStart = Bobs.pixels.filter(p => p.cell[4] > 0 && p.cell[5] > 0);
  const straddleEnd = Bobs.pixels.filter(p => p.cell[14] > 0 && p.cell[15] > 0);
  const sharedCoord = { x: 43, y: 91 };
  const clipSetA = new Set(fx.clipA.map(c => c.y * fx.run.width + c.x));
  const sharedP = sharedCoord.y * fx.run.width + sharedCoord.x;
  const bHasShared = Bobs.pixels.some(p => p.x === sharedCoord.x && p.y === sharedCoord.y);
  const aHasShared = Aobs.pixels.some(p => p.x === sharedCoord.x && p.y === sharedCoord.y);
  check(checks, 'B 存在跨边界像素：(43,91) 在 40s 格两侧都收到正权重',
    straddleStart.some(p => p.x === 43 && p.y === 91) && straddleEnd.length > 0,
    { straddleStart: straddleStart.map(p => `(${p.x},${p.y})`), straddleEnd: straddleEnd.map(p => `(${p.x},${p.y})`) });
  check(checks, '同一坐标 (43,91) 在 A 原片被截断（排除）而在 B 中是有效测量像素',
    fx.run.corrected[0].clip[sharedP] === 1 && !fx.run.hot[sharedP] && clipSetA.has(sharedP)
      && bHasShared === true && aHasShared === false,
    { A_clip: fx.run.corrected[0].clip[sharedP], hot: fx.run.hot[sharedP], B_measured: bHasShared, A_measured: aHasShared });

  // --- 移除 B：A 单独的候选范围变宽，缺测格保留。
  check(checks, '移除 B 后 A 单独容许多个起止（恰为 3×3=9 个候选）',
    onlyA.status === 'ok' && onlyA.candidateCount === 9,
    onlyA.candidates.map(c => `(${c.i},${c.j})`));
  const aPairs = new Set(onlyA.candidates.map(c => `${c.i}:${c.j}`));
  const expectedPairs = new Set([4, 5, 6].flatMap(i => [14, 15, 16].map(j => `${i}:${j}`)));
  check(checks, 'A 单独候选集合恰为起点 {35,40,45} × 终点 {85,90,95}',
    aPairs.size === expectedPairs.size && [...expectedPairs].every(p => aPairs.has(p)),
    [...aPairs]);
  const aStartWidth = onlyA.extrema.start.latest.time - onlyA.extrema.start.earliest.time;
  const aEndWidth = onlyA.extrema.end.latest.time - onlyA.extrema.end.earliest.time;
  const bStartWidth = both.extrema.start.latest.time - both.extrema.start.earliest.time;
  const bEndWidth = both.extrema.end.latest.time - both.extrema.end.earliest.time;
  check(checks, '移除 B 后相容起止范围变宽（起点 0→10s，终点 0→10s）',
    aStartWidth === 10 && aEndWidth === 10 && bStartWidth === 0 && bEndWidth === 0,
    { A: { start: [onlyA.extrema.start.earliest.time, onlyA.extrema.start.latest.time], end: [onlyA.extrema.end.earliest.time, onlyA.extrema.end.latest.time] },
      both: { start: [both.extrema.start.earliest.time, both.extrema.start.latest.time], end: [both.extrema.end.earliest.time, both.extrema.end.latest.time] } });
  const aMissing = onlyA.cells.filter(c => c.label === 'missing').map(c => c.index);
  const aExtinct = onlyA.cells.filter(c => c.label === 'extinct').map(c => c.index);
  const aBright = onlyA.cells.filter(c => c.label === 'bright').map(c => c.index);
  check(checks, 'A 单独时无证据格 {4,5,14,15,17} 标缺测，熄灭格 6–13，全亮格 {0,1,2,3,16}',
    JSON.stringify(aMissing) === JSON.stringify([4, 5, 14, 15, 17])
      && JSON.stringify(aExtinct) === JSON.stringify([6, 7, 8, 9, 10, 11, 12, 13])
      && JSON.stringify(aBright) === JSON.stringify([0, 1, 2, 3, 16]),
    { aMissing, aExtinct, aBright });
  const crossedMissing = [4, 5, 14, 15].map(k => ({ k, crossed: onlyA.candidates.some(c => c.i <= k && k < c.j) }));
  check(checks, '缺测格即使被相容遮挡跨过仍标缺测',
    crossedMissing.every(x => x.crossed) && onlyA.cells.filter(c => c.label === 'missing').every(c => !c.evidence),
    crossedMissing);

  // --- 无掩星仍相容时的标签规则 + 可能熄灭格。
  const noOccCase = analyzeTiming({
    windowStart: 0, windowEnd: 10, cellCount: 4,
    sheets: [plainSheet({ error: 0.8, pixels: [{ x: 2, y: 1, value: 5 }] })],
  });
  check(checks, '无掩星数据在宽误差下支持无掩星解释', noOccCase.noOccultation.compatible === true,
    noOccCase.noOccultation);
  check(checks, '仍支持无掩星时任何有测量格都不标必然熄灭，且存在可能熄灭格',
    noOccCase.cells.every(c => c.evidence && c.label !== 'extinct')
      && noOccCase.cells.some(c => c.label === 'possible'),
    noOccCase.cells.map(c => `${c.index}:${c.label}`));

  // --- 读数等于误差边界算相容。
  const equalityCase = analyzeTiming({
    windowStart: 0, windowEnd: 10, cellCount: 2,
    sheets: [plainSheet({ error: 0.5, pixels: [{ x: 2, y: 1, value: 0.5 }] })],
  });
  const equalityAudit = auditCandidate(equalityCase, 0, 10);
  const equalityRow = equalityAudit.sheets[0].pixels[0];
  check(checks, '残差恰好等于绝对误差限时候选仍相容（<= 语义）',
    equalityCase.status === 'ok' && equalityCase.candidateCount === 1
      && equalityAudit.compatible === true && equalityRow.residual === equalityRow.error && equalityRow.ok === true,
    { residual: equalityRow.residual, error: equalityRow.error, compatible: equalityAudit.compatible });

  // --- 有观测但无任何相容解释 → 测量不一致。
  const conflictCase = analyzeTiming({
    windowStart: 0, windowEnd: 10, cellCount: 2,
    sheets: [plainSheet({ error: 0.5, pixels: [{ x: 2, y: 1, value: 99 }] })],
  });
  check(checks, '有观测却无相容解释时报测量不一致', conflictCase.status === 'inconsistent',
    { status: conflictCase.status, noOcc: conflictCase.noOccultation, candidates: conflictCase.candidateCount });

  // --- 完全没有有效轨迹观测 → 只报缺测。
  const noObsCase = analyzeTiming({
    windowStart: 0, windowEnd: 10, cellCount: 2,
    sheets: [{ id: 'sky-only', status: 'no-sky', open: 0, close: 10, exposure: 10, flux: 1, error: 1,
      sky: { x: 0, y: 0, width: 1, height: 1 }, skyPixelCount: 0, skyMedian: null, pixels: [], pieces: [] }],
  });
  check(checks, '天空窗无有效像素/无轨迹观测时只报缺测',
    noObsCase.status === 'no-observations' && noObsCase.validPixelCount === 0
      && noObsCase.cells.every(c => c.label === 'missing' && !c.evidence),
    { status: noObsCase.status, labels: noObsCase.cells.map(c => c.label) });

  // --- 报告可序列化且审计完整。
  const report = timingReport(both, { truth: auditTruth, rejectedStart: auditRejectedStart });
  let roundTrip = null;
  try { roundTrip = JSON.parse(JSON.stringify(report)); } catch (error) { roundTrip = { error: error.message }; }
  check(checks, '计时结果 JSON 可序列化并含候选与审计',
    roundTrip && roundTrip.status === 'ok' && roundTrip.candidates.length === 1
      && Array.isArray(roundTrip.audits.truth.sheets[0].pixels)
      && roundTrip.audits.rejectedStart.compatible === false,
    { bytes: JSON.stringify(report).length });

  const passed = checks.every(c => c.ok);
  const narrative = {
    grid: { start: fx.grid.start, end: fx.grid.end, cells: fx.grid.count, step: fx.grid.step },
    truth: fx.truth,
    sheets: [
      { id: A.id, open: A.open, close: A.close, exposure: A.exposure, flux: A.flux, error: A.error,
        pixels: A.pixels.length, skyMedian: A.skyMedian, skyPixels: A.skyPixelCount, clippedInFrame: fx.run.corrected[0].clip.reduce((s, b) => s + b, 0) },
      { id: B.id, open: B.open, close: B.close, exposure: B.exposure, flux: B.flux, error: B.error,
        pixels: B.pixels.length, skyMedian: B.skyMedian, skyPixels: B.skyPixelCount, clippedInFrame: fx.run.corrected[1].clip.reduce((s, b) => s + b, 0) },
    ],
    both: {
      status: both.status, candidateCount: both.candidateCount,
      candidates: both.candidates, noOccultation: both.noOccultation, extrema: both.extrema,
      cells: both.cells.map(c => ({ index: c.index, start: c.start, end: c.end, evidence: c.evidence, label: c.label })),
      auditTruthMaxResidual: auditTruth.maxResidual,
      rejectedStartDetail: failing.slice(0, 4).map(r => ({ sheet: r.sheetId, x: r.x, y: r.y, measured: r.measured, predicted: r.predicted, error: r.error, residual: r.residual })),
    },
    onlyA: {
      status: onlyA.status, candidateCount: onlyA.candidateCount,
      pairs: onlyA.candidates.map(c => [c.i, c.j]), extrema: onlyA.extrema,
      labels: onlyA.cells.map(c => ({ index: c.index, label: c.label, evidence: c.evidence })),
    },
    checksPassed: checks.filter(c => c.ok).length,
    checksTotal: checks.length,
  };
  return { passed, checks, narrative };
}
