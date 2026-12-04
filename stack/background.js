import { median } from './median.js';
import { sampleWindow, centerValue } from './levels.js';

function solve3(matrix, vector) {
  const [a, b, c] = matrix;
  const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  const replaced = column => matrix.map((row, i) => row.map((value, j) => (j === column ? vector[i] : value)));
  const dets = [0, 1, 2].map(column => {
    const m = replaced(column);
    return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  });
  return dets.map(value => value / det);
}

// 每通道独立拟合 value = a + b·x + c·y（最小二乘）。
function fit(points, weight = () => 1) {
  const sums = [0, 1, 2].map(() => ({ n: 0, sx: 0, sy: 0, sxx: 0, sxy: 0, syy: 0, sb: 0, sbx: 0, sby: 0 }));
  for (const point of points) {
    const w = weight(point), [x, y] = point.center;
    sums.forEach((sum, c) => {
      const value = point.median[c] * w;
      sum.n += w; sum.sx += w * x; sum.sy += w * y; sum.sxx += w * x * x; sum.sxy += w * x * y; sum.syy += w * y * y;
      sum.sb += value; sum.sbx += value * x; sum.sby += value * y;
    });
  }
  const models = sums.map(sum => solve3([[sum.n, sum.sx, sum.sy], [sum.sx, sum.sxx, sum.sxy], [sum.sy, sum.sxy, sum.syy]], [sum.sb, sum.sbx, sum.sby]));
  return models.every(model => model) ? models : null;
}

// 纯偏移平面：每通道取参考窗中位值的中位数，坡度为 0。
function flat(points) {
  return [0, 1, 2].map(c => [median(points.map(point => point.median[c])), 0, 0]);
}

function robust(points) {
  let model = fit(points);
  if (!model) return null;
  for (let iteration = 0; iteration < 12; iteration++) {
    const residuals = points.map(point => Math.max(...centerValue(model, point.center).map((value, c) => Math.abs(value - point.median[c]))));
    const scale = Math.max(1e-5, median(residuals));
    const weights = new Map(points.map((point, index) => [point, Math.min(1, scale / Math.max(scale, residuals[index]))]));
    const next = fit(points, point => weights.get(point));
    if (!next) break;
    const moved = next.flat().reduce((sum, value, index) => sum + Math.abs(value - model.flat()[index]), 0);
    model = next;
    if (moved < 1e-9) break;
  }
  return model;
}

function subsets(points, limit = 12) {
  const usable = points.slice(0, limit), result = [];
  for (let i = 0; i < usable.length; i++) for (let j = i + 1; j < usable.length; j++) for (let k = j + 1; k < usable.length; k++) {
    const [a, b, c] = [usable[i], usable[j], usable[k]];
    const cross = (b.center[0] - a.center[0]) * (c.center[1] - a.center[1]) - (b.center[1] - a.center[1]) * (c.center[0] - a.center[0]);
    if (Math.abs(cross) > 1e-9) result.push([a, b, c]);
  }
  return result;
}

function candidates(points) {
  const list = [fit(points), robust(points), flat(points)];
  if (points.length > 3) for (const subset of subsets(points)) list.push(fit(subset));
  return list.filter(Boolean);
}

const within = (predicted, measured, tolerance) => predicted.every((value, c) => Math.abs(value - measured[c]) <= tolerance[c] + 1e-12);

function residual(model, windows) {
  return windows.reduce((sum, window) => sum + window.median.reduce((inner, value, c) => inner + Math.abs(centerValue(model, window.center)[c] - value) / Math.max(window.tolerance[c], 1e-6), 0), 0);
}

function better(a, b) {
  if (Math.abs(a.residual - b.residual) > 1e-12) return a.residual < b.residual;
  const flatA = a.model.flat(), flatB = b.model.flat();
  for (let i = 0; i < flatA.length; i++) if (flatA[i] !== flatB[i]) return flatA[i] < flatB[i];
  return false;
}

function evidence(kind, measured, spec, predicted) {
  const difference = predicted.map((value, c) => value - measured.medians[c]);
  return { kind, id: measured.id, predicted, median: measured.medians, difference, tolerance: spec.tolerance,
    valid: measured.valid, minPixels: measured.minPixels, ok: within(predicted, measured.medians, spec.tolerance) };
}

export function levelFrame(frame, spec) {
  const reference = spec.reference.map(window => sampleWindow(frame, window));
  const recheck = spec.recheck.map(window => sampleWindow(frame, window));
  const failed = reason => ({ passed: false, reason, base: null, model: null, reference, recheck, tried: 0 });
  const short = reference.find(window => !window.effective) ?? recheck.find(window => !window.effective);
  if (short) return failed(`${short.id} 有效像素不足（${short.valid} < ${short.minPixels}）`);

  const points = reference.map((window, index) => ({ center: spec.reference[index].center, median: window.medians, tolerance: spec.reference[index].tolerance }));
  const tried = candidates(points);
  const referenceChecks = reference.map((window, index) => ({ window, spec: spec.reference[index] }));
  const recheckChecks = recheck.map((window, index) => ({ window, spec: spec.recheck[index] }));
  const qualified = tried
    .filter(model => referenceChecks.every(({ window, spec }) => within(centerValue(model, spec.center), window.medians, spec.tolerance))
      && recheckChecks.every(({ window, spec }) => within(centerValue(model, spec.center), window.medians, spec.tolerance)))
    .map(model => ({ model, residual: residual(model, referenceChecks.map(({ window, spec }) => ({ center: spec.center, median: window.medians, tolerance: spec.tolerance }))) }));
  if (!qualified.length) {
    const referenceOk = tried.filter(model => referenceChecks.every(({ window, spec }) => within(centerValue(model, spec.center), window.medians, spec.tolerance)));
    if (referenceOk.length) {
      const miss = recheckChecks.find(({ window, spec }) => referenceOk.some(model => !within(centerValue(model, spec.center), window.medians, spec.tolerance)));
      if (miss) return { ...failed(`复测窗超差：${miss.window.id}`), tried: tried.length };
    }
    return { ...failed('没有合格背景平面'), tried: tried.length };
  }

  const chosen = qualified.reduce((best, candidate) => (better(candidate, best) ? candidate : best), qualified[0]);
  const base = [0, 1, 2].map(c => median(referenceChecks.map(({ spec }) => centerValue(chosen.model, spec.center)[c])));
  const windows = [
    ...referenceChecks.map(({ window, spec }) => evidence('reference', window, spec, centerValue(chosen.model, spec.center))),
    ...recheckChecks.map(({ window, spec }) => evidence('recheck', window, spec, centerValue(chosen.model, spec.center)))
  ];
  return { passed: true, reason: null, model: chosen.model, base, windows, reference, recheck, tried: tried.length, qualified: qualified.length, residual: chosen.residual };
}
