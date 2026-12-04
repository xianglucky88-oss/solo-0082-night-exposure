// 掩星计时推断核心。
//
// 解释空间：
//   * 无掩星：全程星光照常；
//   * 掩星：待查窗的 256（或更少）等分格中，两个【不同】格边界之间
//     星光完全消失，即候选 (i, j) 满足 0 <= i < j <= count，
//     熄灭覆盖整格 i..j-1。
// 相容判据：每张测量片的每个有效星迹像素都满足
//   |测量值 - 预测值| <= 该片绝对亮度误差（读数恰在边界也算相容）。
// 多张片曝光时间即使重叠，也各自独立满足同一组误差限。
import { timeGrid, boundaryIndex } from './grid.js';
import { pixelKernels, weightedTime } from './track.js';

export const LABELS = {
  missing: '缺测',
  bright: '全亮',
  possible: '可能熄灭',
  extinct: '必然熄灭',
  conflict: '测量不一致',
};

function attachGrid(sheet, grid) {
  if (sheet.status !== 'measured' || !sheet.pixels.length) {
    sheet.cellKernels = [];
    sheet.prefixes = [];
    return sheet;
  }
  const kernels = pixelKernels(sheet.pieces, sheet.pixels, grid, sheet.open, sheet.close);
  sheet.pixels.forEach((pixel, i) => {
    pixel.cell = kernels[i].cell;
    pixel.prefix = kernels[i].prefix;
    // kfull 以轨迹积分权威值为准，核对应一致。
    pixel.kfull = kernels[i].kfull;
  });
  sheet.cellKernels = kernels;
  return sheet;
}

function predictionFor(pixel, sheet, interval) {
  // interval: null（无掩星）| { kind:'grid', i, j } | { kind:'time', start, end }
  const full = sheet.flux * pixel.kfull;
  if (!interval) return full;
  let occultedWeight;
  if (interval.kind === 'grid') {
    occultedWeight = pixel.prefix[interval.j] - pixel.prefix[interval.i];
  } else {
    occultedWeight = weightedTime(sheet.pieces, pixel.x, pixel.y, interval.start, interval.end);
  }
  return sheet.flux * (pixel.kfull - occultedWeight);
}

function evaluate(sheets, interval, { rows = false } = {}) {
  let compatible = true;
  let maxResidual = 0;
  let worst = null;
  const sheetRows = [];
  for (const sheet of sheets) {
    if (sheet.status !== 'measured' || !sheet.pixels.length) continue;
    const rowsOut = rows ? [] : null;
    for (const pixel of sheet.pixels) {
      const predicted = predictionFor(pixel, sheet, interval);
      const residual = Math.abs(pixel.value - predicted);
      const ok = Number.isFinite(residual) && residual <= sheet.error; // 等于误差边界同样相容
      if (Number.isFinite(residual) && residual > maxResidual) {
        maxResidual = residual;
        worst = { sheetId: sheet.id, x: pixel.x, y: pixel.y, residual, error: sheet.error };
      }
      if (rows) {
        rowsOut.push({
          x: pixel.x, y: pixel.y, measured: pixel.value, predicted,
          error: sheet.error, residual, ok,
          weightedFull: pixel.kfull,
          weightedOcc: interval ? (interval.kind === 'grid'
            ? pixel.prefix[interval.j] - pixel.prefix[interval.i]
            : weightedTime(sheet.pieces, pixel.x, pixel.y, interval.start, interval.end)) : 0,
        });
      }
      if (!ok && compatible) compatible = false;
    }
    if (rows) sheetRows.push({ id: sheet.id, frameId: sheet.frameId, error: sheet.error, pixels: rowsOut });
  }
  return rows
    ? { compatible, maxResidual, worst, sheets: sheetRows }
    : { compatible, maxResidual, worst };
}

export function analyzeTiming(input) {
  const grid = timeGrid(input.windowStart, input.windowEnd, input.cellCount ?? 256);
  const sheets = (input.sheets ?? []).map(s => attachGrid(s, grid));
  const measured = sheets.filter(s => s.status === 'measured' && s.pixels.length > 0);
  const validPixelCount = measured.reduce((sum, s) => sum + s.pixels.length, 0);

  const base = {
    grid,
    sheets: sheets.map(sheetSummary),
    measuredSheetCount: measured.length,
    validPixelCount,
  };

  if (validPixelCount === 0) {
    // 完全没有有效轨迹观测：只报缺测。
    return {
      ...base,
      status: 'no-observations',
      noOccultation: null,
      candidates: [],
      extrema: null,
      cells: grid.boundaries.slice(0, -1).map((start, k) => ({
        index: k, start, end: grid.boundaries[k + 1], evidence: false, label: 'missing',
      })),
      audit() { throw Error('没有有效轨迹观测，无法核对候选'); },
    };
  }

  const noOccultation = evaluate(measured, null);

  const candidates = [];
  for (let i = 0; i < grid.count; i++) {
    for (let j = i + 1; j <= grid.count; j++) {
      const interval = { kind: 'grid', i, j };
      const result = evaluate(measured, interval);
      if (result.compatible) {
        candidates.push({
          i, j, start: grid.boundaries[i], end: grid.boundaries[j],
          maxResidual: result.maxResidual, worst: result.worst,
        });
      }
    }
  }

  const status = noOccultation.compatible || candidates.length ? 'ok' : 'inconsistent';

  // 每格证据：是否有有效星迹像素在该格时间内收到过正权重。
  const evidence = new Array(grid.count).fill(false);
  for (const sheet of measured) {
    for (const pixel of sheet.pixels) {
      for (let k = 0; k < grid.count; k++) if (pixel.cell[k] > 0) evidence[k] = true;
    }
  }

  const explanations = [];
  if (noOccultation.compatible) explanations.push({ kind: 'none' });
  for (const c of candidates) explanations.push({ kind: 'occ', i: c.i, j: c.j });

  const cells = grid.boundaries.slice(0, -1).map((start, k) => {
    let label;
    if (!evidence[k]) label = 'missing';
    else if (status === 'inconsistent') label = 'conflict';
    else {
      let allCovered = true;
      let someCovered = false;
      for (const e of explanations) {
        const covered = e.kind === 'occ' && e.i <= k && k < e.j;
        if (covered) someCovered = true; else allCovered = false;
      }
      label = allCovered ? 'extinct' : someCovered ? 'possible' : 'bright';
    }
    return { index: k, start, end: grid.boundaries[k + 1], evidence: evidence[k], label };
  });

  const extrema = candidates.length ? {
    start: {
      earliest: boundaryPoint(grid, candidates.reduce((a, c) => c.start < a.start ? c : a, candidates[0]).i),
      latest: boundaryPoint(grid, candidates.reduce((a, c) => c.start > a.start ? c : a, candidates[0]).i),
    },
    end: {
      earliest: boundaryPoint(grid, candidates.reduce((a, c) => c.end < a.end ? c : a, candidates[0]).j),
      latest: boundaryPoint(grid, candidates.reduce((a, c) => c.end > a.end ? c : a, candidates[0]).j),
    },
  } : null;

  const result = {
    ...base,
    status,
    noOccultation: { compatible: noOccultation.compatible, maxResidual: noOccultation.maxResidual, worst: noOccultation.worst },
    candidates,
    candidateCount: candidates.length,
    extrema,
    cells,
    _measured: measured,
  };

  result.audit = (start, end) => auditCandidate(result, start, end);
  return result;
}

function boundaryPoint(grid, index) {
  return { index, time: grid.boundaries[index] };
}

function sheetSummary(sheet) {
  return {
    id: sheet.id, frameId: sheet.frameId, frameIndex: sheet.frameIndex,
    status: sheet.status, open: sheet.open, close: sheet.close, exposure: sheet.exposure,
    flux: sheet.flux, error: sheet.error,
    sky: sheet.sky, skyPixelCount: sheet.skyPixelCount, skyMedian: sheet.skyMedian,
    pixelCount: sheet.pixels.length,
  };
}

// 核对指定起止的候选：返回每张片每个有效像素的原片坐标、测量值、预测值与误差限。
// start/end 可以是格边界时刻（枚举候选）或任意时刻（直接积分）。
export function auditCandidate(result, start, end) {
  if (!result || result.status === 'no-observations') throw Error('没有有效轨迹观测，无法核对候选');
  const grid = result.grid;
  const i = boundaryIndex(grid, start);
  const j = boundaryIndex(grid, end);
  const gridAligned = i >= 0 && j >= 0 && i < j;
  const interval = gridAligned ? { kind: 'grid', i, j } : { kind: 'time', start, end };
  const evaluation = evaluate(result._measured, interval, { rows: true });
  return {
    start, end, gridAligned,
    boundary: gridAligned ? { i, j } : null,
    compatible: evaluation.compatible,
    maxResidual: evaluation.maxResidual,
    worst: evaluation.worst,
    sheets: evaluation.sheets,
  };
}

// 核对无掩星解释（全程星光照常）的逐像素明细。
export function auditNoOccultation(result) {
  if (!result || result.status === 'no-observations') throw Error('没有有效轨迹观测，无法核对候选');
  const evaluation = evaluate(result._measured, null, { rows: true });
  return { kind: 'none', compatible: evaluation.compatible, maxResidual: evaluation.maxResidual, worst: evaluation.worst, sheets: evaluation.sheets };
}

// 把分析结果压缩成可 JSON 序列化的报告（去掉函数与内部对象）。
export function timingReport(result, audits = {}) {
  return {
    status: result.status,
    grid: { start: result.grid.start, end: result.grid.end, count: result.grid.count, step: result.grid.step, boundaries: result.grid.boundaries },
    sheets: result.sheets,
    measuredSheetCount: result.measuredSheetCount,
    validPixelCount: result.validPixelCount,
    noOccultation: result.noOccultation,
    candidateCount: result.candidateCount,
    candidates: result.candidates.map(c => ({ ...c })),
    extrema: result.extrema,
    cells: result.cells,
    audits,
  };
}
