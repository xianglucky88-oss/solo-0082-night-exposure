// 星点窗口诊断：沿预计拖线方向投影，划分中心窄带、两侧 2–3 像素平行条、
// 预计线段两端之外 2–3 像素的端区。判定保留沿方向、长度相符、集中窄带的长星迹，
// 拒绝明显向侧面拖散或越过预计两端的星迹。临界形状交给本规则判定并保留全部测量。
import { fitBackground, windowResiduals } from './background.js';
import { labelComponents, hasRawClip } from './components.js';
import { project, normalize } from './geometry.js';

export const SIDE_MIN = 2;
export const SIDE_MAX = 3;
export const CENTER_HALF = 1.5;
export const SIDE_SHARE = 0.6;
export const END_SHARE = 0.6;

function classifyZone(proj, halfLength) {
  const absT = Math.abs(proj.t);
  const beyond = Math.abs(proj.s) - halfLength;
  // 端区优先：中心线窄带内、越过预计端点 2–3 像素（像素中心距 1.5–3.5）的信号归端区。
  if (absT <= CENTER_HALF && beyond > SIDE_MIN - 0.5 && beyond <= SIDE_MAX + 0.5) {
    return proj.s < 0 ? 'endNeg' : 'endPos';
  }
  if (absT <= CENTER_HALF && beyond <= SIDE_MAX + 0.5) return 'center';
  // 侧条：垂直方向相隔 2–3 像素的平行条，且未越过端点。
  if (absT > SIDE_MIN - 0.5 && absT <= SIDE_MAX + 0.5 && beyond <= SIDE_MAX + 0.5) {
    return proj.t < 0 ? 'sideNeg' : 'sidePos';
  }
  return 'other';
}

export function diagnoseWindow(frame, win, width, hot) {
  const plane = fitBackground(frame.rgb, width, win, win.background);
  const { cells, noise, threshold } = windowResiduals(frame.rgb, width, win, plane);
  const rawClip = hasRawClip(frame.clip, width, win);
  const components = labelComponents(cells, width, win, hot, frame.clip, threshold);
  const brightPoints = components.length;
  const hotPixels = cells.filter(c => hot[c.y * width + c.x]).length;
  const clippedPixels = cells.filter(c => frame.clip[c.y * width + c.x]).length;

  const reject = reason => ({
    id: win.id, status: 'invalid', reason, brightPoints, hotPixels, clippedPixels,
    background: { declared: win.background, fitted: plane.a, slopeX: plane.b, slopeY: plane.c },
    noise, threshold, fractions: null,
  });

  // 含原始裁切的窗口不能冒充好证据；诊断只认暗场扣除、曝光校正后的窗口。
  if (rawClip) return reject('raw-clip');
  // 热点或没有高出背景的点不充当亮点。
  if (brightPoints < win.minBright) return reject(brightPoints === 0 ? 'no-bright-point' : 'below-min-bright');

  const centerX = win.x + win.width / 2;
  const centerY = win.y + win.height / 2;
  const [ux, uy] = win.ux !== undefined ? [win.ux, win.uy] : normalize(win.dx, win.dy);
  const halfLength = win.length / 2;
  const zones = { center: 0, sideNeg: 0, sidePos: 0, endNeg: 0, endPos: 0, other: 0 };
  let total = 0;
  for (const cell of cells) {
    if (cell.residual <= 0) continue;
    const proj = project(cell.x, cell.y, centerX, centerY, ux, uy);
    cell.s = proj.s;
    cell.t = proj.t;
    cell.zone = classifyZone(proj, halfLength);
    zones[cell.zone] += cell.residual;
    total += cell.residual;
  }
  const side = zones.sideNeg + zones.sidePos;
  const end = zones.endNeg + zones.endPos;
  let minS = Infinity, maxS = -Infinity;
  for (const cell of cells) {
    // 跨度只统计高出噪声门限的信号，避免量化微残差把长度撑满整个窗口。
    if (cell.residual <= threshold) continue;
    minS = Math.min(minS, cell.s);
    maxS = Math.max(maxS, cell.s);
  }
  if (!Number.isFinite(minS)) { minS = 0; maxS = 0; }
  if (!(total > 0)) return reject('no-bright-point');
  const fractions = {
    totalMass: total,
    center: zones.center / total,
    side: side / total,
    sideNeg: zones.sideNeg / total,
    sidePos: zones.sidePos / total,
    sideBalance: side > 0 ? Math.min(zones.sideNeg, zones.sidePos) / Math.max(zones.sideNeg, zones.sidePos) : 0,
    end: end / total,
    endNeg: zones.endNeg / total,
    endPos: zones.endPos / total,
    observedLength: maxS - minS,
    lengthRatio: (maxS - minS) / win.length,
    span: [minS, maxS],
    expectedHalf: halfLength,
  };

  // 临界形状由本规则判定：先看硬性异常，再看窄带符合度；
  // 介于两者之间的标 borderline 并附主导原因与全部测量，点查时可复核。
  let status = 'normal';
  let reason = null;
  if (fractions.side >= SIDE_SHARE && fractions.sideBalance >= 0.5) {
    status = 'anomaly';
    reason = 'side-spread';
  } else if (fractions.end >= END_SHARE && fractions.lengthRatio > 1.4) {
    status = 'anomaly';
    reason = 'longitudinal-spread';
  } else if (fractions.center >= 0.75 && fractions.side < 0.15 && fractions.end < 0.10
    && fractions.lengthRatio >= 0.8 && fractions.lengthRatio <= 1.1) {
    status = 'normal';
  } else {
    status = 'borderline';
    reason = fractions.side > fractions.end ? 'side-tendency' : 'longitudinal-tendency';
  }

  return {
    id: win.id, status, reason, brightPoints, hotPixels, clippedPixels,
    background: { declared: win.background, fitted: plane.a, slopeX: plane.b, slopeY: plane.c },
    noise, threshold, fractions,
  };
}
