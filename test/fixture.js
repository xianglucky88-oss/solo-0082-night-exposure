// 区域透过率校正的合成夹具：小画幅、可控透过率与背景、不同曝光秒数。
// 合成在线性域生成，再经 sRGB 量化为 8 位，与真实导入路径一致。
import { encode } from '../stack/srgb.js';

export const WIDTH = 48;
export const HEIGHT = 32;

// 2×2 天区网格，每个结点三颗校准星，3×3 星窗各配正上方 3×3 背景窗。
const STAR_W = 3;
const nodeSpots = [
  { x: 2, y: 6 }, { x: 2, y: 16 },
  { x: 32, y: 6 }, { x: 32, y: 16 }
];

export function nodeWindows() {
  return [
    { x: 2, y: 2, stars: spotStars(2, 6) },
    { x: 44, y: 2, stars: spotStars(32, 6) },
    { x: 2, y: 28, stars: spotStars(2, 16) },
    { x: 44, y: 28, stars: spotStars(32, 16) }
  ];
}

// 三颗星横向排列，星窗在 (ox+6k, oy)；背景窗在其正上方两行，互不重叠。
function spotStars(ox, oy) {
  return [0, 1, 2].map(k => ({
    star: { x: ox + 6 * k, y: oy, w: STAR_W, h: STAR_W },
    background: { x: ox + 6 * k, y: oy - 5, w: STAR_W, h: STAR_W }
  }));
}

// 每颗校准星在单位秒、透过率为 1 时的总通量率（三色合计），均匀分摊到星窗 9 个像素后
// 再按色比分配到通道；取值保证 12 秒、透过率 0.8 时峰值仍低于饱和，且远高于量化噪声。
const STAR_RATE = 1.2;
const COLOR_RATIO = [0.5, 0.35, 0.15];
// 暗电流率（每通道恒定），低于热点阈值 0.009；暗场用 4 秒曝光压低相对量化误差。
const DARK_RATE = [0.0015, 0.0018, 0.0021];
// 天光背景率基准（逐通道），用 sky 系数逐帧缩放；保持在线性量化段且远低于星信号。
const SKY_RATE = [0.0008, 0.001, 0.0012];

function setPixel(buffer, width, x, y, rgb) {
  const base = (y * width + x) * 3;
  for (let c = 0; c < 3; c++) buffer[base + c] = rgb[c];
}

function nodeIndex(node) {
  const col = node.x === 2 ? 0 : 1;
  const row = node.y === 6 ? 0 : 1;
  return row * 2 + col;
}
function paintLights({ exposure, transmission, sky, defects = [], starScale = [] }) {
  const buffer = new Float32Array(WIDTH * HEIGHT * 3);
  for (let p = 0; p < WIDTH * HEIGHT; p++) {
    for (let c = 0; c < 3; c++) {
      buffer[p * 3 + c] = DARK_RATE[c] * exposure + sky * SKY_RATE[c] * exposure;
    }
  }
  for (const node of nodeSpots) {
    const q = transmission[nodeIndex(node)];
    const spots = [0, 1, 2].map(k => ({ x: node.x + 6 * k, y: node.y }));
    for (const [starIndex, spot] of spots.entries()) {
      // 逐星缩放，模拟同一结点三颗校准星测得不同透过率；缺省为 1。
      const scale = starScale[nodeIndex(node)]?.[starIndex] ?? 1;
      for (let dy = 0; dy < STAR_W; dy++) for (let dx = 0; dx < STAR_W; dx++) {
        const rgb = COLOR_RATIO.map((ratio, c) =>
          buffer[((spot.y + dy) * WIDTH + spot.x + dx) * 3 + c] + q * scale * STAR_RATE * ratio * exposure / (STAR_W * STAR_W));
        setPixel(buffer, WIDTH, spot.x + dx, spot.y + dy, rgb);
      }
    }
  }
  for (const defect of defects) setPixel(buffer, WIDTH, defect.x, defect.y, defect.rgb);
  return buffer;
}

function toRgba(linear) {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let p = 0; p < WIDTH * HEIGHT; p++) {
    for (let c = 0; c < 3; c++) rgba[p * 4 + c] = encode(linear[p * 3 + c]);
    rgba[p * 4 + 3] = 255;
  }
  return rgba;
}

export function lightFrame(id, exposure, transmission, sky = 1, defects = [], starScale = []) {
  return { id, exposure, rgba: toRgba(paintLights({ exposure, transmission, sky, defects, starScale })) };
}

export function darkFrame(id, exposure = 1, hot = []) {
  const linear = new Float32Array(WIDTH * HEIGHT * 3);
  for (let p = 0; p < WIDTH * HEIGHT; p++) {
    for (let c = 0; c < 3; c++) linear[p * 3 + c] = DARK_RATE[c] * exposure;
  }
  // 热点：暗电流率高于热点阈值 0.009，但亮度本身不饱和，灯帧该位置不会触发 clip。
  for (const point of hot) setPixel(linear, WIDTH, point.x, point.y, [0.02, 0.02, 0.02]);
  return { id, exposure, rgba: toRgba(linear) };
}

// 在格中央（无星点）放置一个测试像素，给定每帧的线性亮度，用于核对选源差异。
export function setTestPixel(frames, x, y, values) {
  frames.forEach((frame, i) => {
    if (values[i] === undefined) return;
    const p = y * WIDTH + x;
    for (let c = 0; c < 3; c++) frame.rgba[p * 4 + c] = encode(values[i]);
  });
}

export const FIXTURE = { WIDTH, HEIGHT, STAR_RATE, COLOR_RATIO, SKY_RATE };
