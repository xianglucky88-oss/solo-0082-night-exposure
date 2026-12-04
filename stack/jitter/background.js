// 线性背景：在暗场扣除、曝光校正后的窗口上拟合亮度平面 L = a + bx + cy，
// 残差 = 观测亮度 - max(拟合值, 声明背景)。残差才是星迹证据。
import { median } from '../median.js';
import { luminance } from '../luminance.js';

function invert3(m) {
  const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
    - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
    + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  if (Math.abs(det) < 1e-14) return null;
  const cof = [
    [m[1][1] * m[2][2] - m[1][2] * m[2][1], m[0][2] * m[2][1] - m[0][1] * m[2][2], m[0][1] * m[1][2] - m[0][2] * m[1][1]],
    [m[1][2] * m[2][0] - m[1][0] * m[2][2], m[0][0] * m[2][2] - m[0][2] * m[2][0], m[0][2] * m[1][0] - m[0][0] * m[1][2]],
    [m[1][0] * m[2][1] - m[1][1] * m[2][0], m[0][1] * m[2][0] - m[0][0] * m[2][1], m[0][0] * m[1][1] - m[0][1] * m[1][0]],
  ];
  return cof.map(row => row.map(v => v / det));
}

// 迭代再加权最小二乘：正残差（星迹）权重按 exp(-r/σ) 衰减，
// 负残差（背景起伏）保持权重。初值为声明背景常数平面，保证星迹抬不高基线。
export function fitBackground(rgb, width, win, declared) {
  const samples = [];
  for (let wy = 0; wy < win.height; wy++) {
    for (let wx = 0; wx < win.width; wx++) {
      const p = (win.y + wy) * width + (win.x + wx);
      samples.push({ x: wx, y: wy, l: luminance(rgb, p * 3) });
    }
  }
  // 权重尺度同时覆盖背景起伏与星迹信号跨度：σ 太小时亮像素权重会被一次性清零，
  // 迭代无法区分背景与星迹；取 MAD 与亮暗像素间距的稳健估计的较大者。
  const levels = samples.map(s => s.l).sort((a, b) => a - b);
  const gap = levels[Math.floor(levels.length * 0.85)] - levels[Math.floor(levels.length * 0.15)];
  const sigma = Math.max(median(samples.map(s => Math.abs(s.l - declared))), gap * 0.5, 1e-3);
  let params = [declared, 0, 0];
  for (let iter = 0; iter < 6; iter++) {
    const m = Array.from({ length: 3 }, () => [0, 0, 0]);
    const rhs = [0, 0, 0];
    for (const s of samples) {
      const pred = params[0] + params[1] * s.x + params[2] * s.y;
      const resid = s.l - pred;
      const w = resid > 0 ? Math.exp(-resid / sigma) : 1;
      const basis = [1, s.x, s.y];
      for (let i = 0; i < 3; i++) {
        rhs[i] += w * basis[i] * s.l;
        for (let j = 0; j < 3; j++) m[i][j] += w * basis[i] * basis[j];
      }
    }
    const inv = invert3(m);
    if (!inv) break;
    const next = [0, 1, 2].map(i => inv[i].reduce((sum, v, j) => sum + v * rhs[j], 0));
    if (!next.every(Number.isFinite)) break;
    params = next;
  }
  if (!params.every(Number.isFinite)) return { a: declared, b: 0, c: 0 };
  return { a: params[0], b: params[1], c: params[2] };
}

// 逐像素残差与背景估计，返回供点查复核的明细。
export function windowResiduals(rgb, width, win, plane) {
  const cells = [];
  const residuals = [];
  for (let wy = 0; wy < win.height; wy++) {
    for (let wx = 0; wx < win.width; wx++) {
      const x = win.x + wx;
      const y = win.y + wy;
      const p = y * width + x;
      const observed = luminance(rgb, p * 3);
      const fitted = plane.a + plane.b * wx + plane.c * wy;
      const baseline = Math.max(fitted, win.background);
      const residual = observed - baseline;
      cells.push({ x, y, wx, wy, observed, fitted, baseline, residual });
      residuals.push(residual);
    }
  }
  const floor = median(residuals.map(v => Math.abs(v)));
  // 噪声门限：MAD 量级，至少保留一个可分辨的线性亮度下限。
  const noise = Math.max(floor * 1.4826, 1e-4);
  const threshold = 2.5 * noise;
  return { cells, noise, threshold };
}
