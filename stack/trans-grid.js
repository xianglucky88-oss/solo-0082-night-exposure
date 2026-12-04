import { luminance } from './luminance.js';
import { cellWeights } from './grid.js';

function interpolateScalar(frameGrid, corners, key) {
  let value = 0;
  for (const corner of corners) {
    const node = frameGrid.nodes[corner.node];
    if (!node.valid) return null;
    // 有正权重的结点无效：该帧在此像素不竞争。
    value += node[key] * corner.w;
  }
  return value;
}

function interpolateBackground(frameGrid, corners) {
  const rgb = [0, 0, 0];
  for (const corner of corners) {
    const node = frameGrid.nodes[corner.node];
    if (!node.valid) return null;
    for (let c = 0; c < 3; c++) rgb[c] += node.background[c] * corner.w;
  }
  return rgb;
}

const inTrust = (value, trust) => Number.isFinite(value) && value >= trust.low && value <= trust.high;

// 单帧在单个像素上的网格校正结果；不竞争时 eligible 为 false 并给出原因。
export function gridCandidate(calibration, frameGrid, pixel, x, y) {
  const grid = calibration.grid;
  const corners = cellWeights(grid, x, y);
  if (!corners) return { eligible: false, reason: 'outside-grid' };
  const exposure = frameGrid.exposure;
  const typical = interpolateScalar(frameGrid, corners, 'typical');
  const upper = interpolateScalar(frameGrid, corners, 'upper');
  const background = interpolateBackground(frameGrid, corners);
  if (typical === null || upper === null || background === null) return { eligible: false, reason: 'invalid-node' };
  // 任一个局部透过率估计超出给定可信区间：该帧在该像素不竞争。
  if (!inTrust(typical, calibration.trust) || !inTrust(upper, calibration.trust)) return { eligible: false, reason: 'trust' };
  const corrected = calibration.raw[frameGrid.order];
  if (corrected.clip[pixel]) return { eligible: false, reason: 'clip' };
  const base = pixel * 3;
  const linear = [0, 0, 0];
  const residual = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    // 扣暗场颜色减去插值得到的本帧线性背景，逐色负值记为零。
    const sub = Math.max(0, corrected.darkSub[base + c] - background[c]);
    residual[c] = sub;
    // 保守线性亮度：除以曝光秒数与局部透过率上界。
    linear[c] = sub / (exposure * upper);
  }
  const conservative = luminance(linear, 0);
  // 成片显示用：同一份扣背景颜色除以典型透过率与曝光秒数，再补回晴空参考背景。
  const display = residual.map((value, c) => value / (exposure * typical) + calibration.referenceBackground[base + c]);
  return { eligible: true, typical, upper, background, conservative, display, order: frameGrid.order };
}

// 逐像素在全部竞争帧中选源；同亮时沿用序列较早帧（严格大于比较）。
export function gridWinner(calibration, pixel, x, y) {
  let chosen = null, score = -Infinity, eligible = 0;
  const reasons = {};
  for (const frameGrid of calibration.frames) {
    // 原有的帧级排除仍然适用。
    if (calibration.included && !calibration.included[frameGrid.order]) continue;
    const candidate = gridCandidate(calibration, frameGrid, pixel, x, y);
    if (!candidate.eligible) { reasons[candidate.reason] = (reasons[candidate.reason] ?? 0) + 1; continue; }
    eligible++;
    if (candidate.conservative > score) { chosen = candidate; score = candidate.conservative; }
  }
  return { chosen, eligible, reasons };
}

export { cellWeights };
