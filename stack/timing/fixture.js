// 计时核对样片：用两张【时间重叠】的测量片构造题目要求的核对叙事。
//
// 设计（数值可被 stack/timing/verify.js 与 tools/timing-demo.js 断言）：
//   * 待查窗 [15,105] 等分成 18 格（每格 5s），边界 b_k = 15 + 5k；
//   * 真实掩星 [40,90] = 边界 (i=5, j=15)，熄灭格 5..14；
//   * 同一颗星、同一固定机位，全局轨迹 c(t) 为匀速直线；
//   * A 片开门 15（=b0）、曝光 85s、关门 100（=b17），覆盖起止两侧；
//     但起止边界邻格上的其他星迹点被原片截断（饱和），这些像素不作测量，
//     于是 A 单独只能把起止缩到各 3 个格边界（35–45 / 85–95）；
//   * B 片开门 30（=b3）、曝光 75s、关门 105（=b18），与 A 重叠 [30,100]；
//     B 在两个边界两侧都有干净的跨格像素（同一坐标在 A 中被裁切、在 B 中有效），
//     把相容解释唯一缩到真实 (5,15)；
//   * 移除 B 后，A 独有证据之外的格（裁切缺口与 B 专属尾格）显示缺测，
//     即使相容遮挡跨过它们。
import { createRun } from '../run.js';
import { encode } from '../srgb.js';
import { buildPieces, weightedTime } from './track.js';

export const NARRATIVE = Object.freeze({
  width: 160,
  height: 120,
  windowStart: 15,
  windowEnd: 105,
  cells: 18,
  truthStart: 40,
  truthEnd: 90,
  truthI: 5,
  truthJ: 15,
  flux: 0.9,
  errorA: 0.02,
  errorB: 0.02,
  darkExposure: 20,
  noise: 0.0016,
  path: { x0: 25, y0: 100, vx: 0.45, vy: -0.22 },
  skyBytes: [17, 27, 50],
  darkRate: [0.00008, 0.00009, 0.00011],
  hot: [{ x: 53, y: 86 }, { x: 150, y: 20 }],
  clipLabel: 'A 片起止边界邻格的饱和星迹点',
});

export function pathAt(t, p = NARRATIVE.path) {
  return { x: p.x0 + p.vx * t, y: p.y0 + p.vy * t };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function trackFor(open, close) {
  const a = pathAt(open), b = pathAt(close);
  return [{ t: open, x: a.x, y: a.y }, { t: close, x: b.x, y: b.y }];
}

// 选出 A 片中与真实起止边界相邻格（i-1..i 与 j-1..j）有正权重的全部有效轨迹像素，
// 这些点在原片中被饱和裁切，从而抹掉 A 的精确边界约束。
export function selectClipCoordinates(configA, grid, close) {
  const pieces = buildPieces(configA.track);
  const bandCells = new Set([NARRATIVE.truthI - 1, NARRATIVE.truthI, NARRATIVE.truthJ - 1, NARRATIVE.truthJ]);
  const coords = [];
  for (let y = 0; y < NARRATIVE.height; y++) {
    for (let x = 0; x < NARRATIVE.width; x++) {
      const kfull = weightedTime(pieces, x, y, configA.open, close);
      if (kfull <= 0) continue;
      for (const k of bandCells) {
        const got = weightedTime(pieces, x, y, grid.boundaries[k], grid.boundaries[k + 1]);
        if (got > 0) { coords.push({ x, y }); break; }
      }
    }
  }
  return coords;
}

function paintLight({ id, exposure, open, close, track, clipCoords, seed }) {
  const { width: W, height: H } = NARRATIVE;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const pieces = buildPieces(track);
  const rnd = mulberry32(seed);
  const skyLin = NARRATIVE.skyBytes.map(b => {
    const c = b / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const clipSet = new Set(clipCoords.map(({ x, y }) => y * W + x));
  const hotSet = new Set(NARRATIVE.hot.map(({ x, y }) => y * W + x));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const star = NARRATIVE.flux * (
        weightedTime(pieces, x, y, open, close)
        - weightedTime(pieces, x, y, NARRATIVE.truthStart, NARRATIVE.truthEnd)
      );
      const noise = (rnd() * 2 - 1) * NARRATIVE.noise;
      const linear = [0, 1, 2].map(c => Math.min(1, Math.max(0,
        skyLin[c] + NARRATIVE.darkRate[c] * exposure + star + noise * (0.6 + 0.4 * c))));
      const at = p * 4;
      rgba[at] = encode(linear[0]);
      rgba[at + 1] = encode(linear[1]);
      rgba[at + 2] = encode(linear[2]);
      rgba[at + 3] = 255;
      if (hotSet.has(p)) { rgba[at] = 238; rgba[at + 1] = 84; rgba[at + 2] = 111; }
      if (clipSet.has(p)) { rgba[at] = 255; rgba[at + 1] = 255; rgba[at + 2] = 255; }
    }
  }
  return { id, exposure, rgba };
}

function paintDark(id, index) {
  const { width: W, height: H, darkExposure: E } = NARRATIVE;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const hotSet = new Set(NARRATIVE.hot.map(({ x, y }) => y * W + x));
  for (let p = 0; p < W * H; p++) {
    const at = p * 4;
    for (let c = 0; c < 3; c++) {
      const value = NARRATIVE.darkRate[c] * E + index * 0.00012;
      rgba[at + c] = encode(Math.min(1, value));
    }
    rgba[at + 3] = 255;
    if (hotSet.has(p)) { rgba[at] = 209; rgba[at + 1] = 80; rgba[at + 2] = 102; }
  }
  return { id, exposure: E, rgba };
}

export function narrativeConfigs() {
  const grid = { start: NARRATIVE.windowStart, end: NARRATIVE.windowEnd, count: NARRATIVE.cells,
    step: (NARRATIVE.windowEnd - NARRATIVE.windowStart) / NARRATIVE.cells,
    boundaries: Array.from({ length: NARRATIVE.cells + 1 }, (_, k) => NARRATIVE.windowStart + k * (NARRATIVE.windowEnd - NARRATIVE.windowStart) / NARRATIVE.cells) };
  const configA = {
    id: '测量片 A（15–100s，与 B 重叠）',
    frameIndex: 0,
    open: NARRATIVE.windowStart,
    track: trackFor(NARRATIVE.windowStart, 100),
    flux: NARRATIVE.flux,
    error: NARRATIVE.errorA,
    sky: { x: 120, y: 92, width: 32, height: 22 },
  };
  const configB = {
    id: '测量片 B（30–105s，与 A 重叠）',
    frameIndex: 1,
    open: 30,
    track: trackFor(30, NARRATIVE.windowEnd),
    flux: NARRATIVE.flux,
    error: NARRATIVE.errorB,
    sky: { x: 8, y: 8, width: 34, height: 20 },
  };
  const clipA = selectClipCoordinates(configA, grid, 100);
  return { grid, configA, configB, clipA };
}

export function buildNarrativeFixture() {
  const { grid, configA, configB, clipA } = narrativeConfigs();
  const frameA = paintLight({
    id: configA.id, exposure: 85, open: configA.open, close: 100,
    track: configA.track, clipCoords: clipA, seed: 0x51A7A,
  });
  const frameB = paintLight({
    id: configB.id, exposure: 75, open: configB.open, close: NARRATIVE.windowEnd,
    track: configB.track, clipCoords: [], seed: 0xB0B,
  });
  const dark = [1, 2, 3].map(i => paintDark(`核对暗场 ${i}`, i - 1));
  const run = createRun({ width: NARRATIVE.width, height: NARRATIVE.height, reference: 60, frames: [frameA, frameB], dark });
  return { run, grid, configA, configB, clipA, truth: { start: NARRATIVE.truthStart, end: NARRATIVE.truthEnd, i: NARRATIVE.truthI, j: NARRATIVE.truthJ } };
}
