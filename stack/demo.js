import { field } from './demo-field.js';
import { decode, encode } from './srgb.js';
const WIDTH = 192, HEIGHT = 128;
function synthetic(paint) {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) rgba.set([...paint(x, y), 255], 4 * (y * WIDTH + x));
  return rgba;
}
const hot = (x, y) => (x === 38 && y === 32) || (x === 149 && y === 84);
// 在线性域叠加斜坡：amp 为全幅亮度差，坡向由符号决定。
function ramp(rgba, width, height, amp, offset, boost) {
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x, edge = amp * ((x / (width - 1) - 0.5) + (y / (height - 1) - 0.5));
    const bright = boost && x >= boost.x && x < boost.x + boost.width && y >= boost.y && y < boost.y + boost.height ? boost.amount : 0;
    for (let c = 0; c < 3; c++) out[p * 4 + c] = encode(Math.min(1, Math.max(0, decode(rgba[p * 4 + c]) + edge + offset + bright)));
    out[p * 4 + 3] = 255;
  }
  return out;
}

// 校平样片：两张斜坡相反的曝光、一张整体偏亮的曝光与一张只在复测窗变亮的曝光。
export const levelingWindows = Object.freeze({
  reference: [
    { id: '参考窗 A', x: 4, y: 4, width: 18, height: 14, minPixels: 120, tolerance: 0.012 },
    { id: '参考窗 B', x: 170, y: 4, width: 18, height: 14, minPixels: 120, tolerance: 0.012 },
    { id: '参考窗 C', x: 4, y: 60, width: 18, height: 14, minPixels: 120, tolerance: 0.012 }
  ],
  recheck: [{ id: '复测窗 D', x: 168, y: 60, width: 18, height: 14, minPixels: 120, tolerance: 0.012 }],
  quality: { id: '天空质检区 E', x: 62, y: 78, width: 96, height: 16, minPixels: 600 }
});

// 仅两张斜坡相反的曝光；recheckBoost 时让第二张只在复测窗变亮。
export function slopes(recheckBoost = false) {
  const full = sloped();
  const pair = full.frames.slice(0, 2);
  if (recheckBoost) {
    const w = levelingWindows.recheck[0], frame = pair[1], out = new Uint8ClampedArray(frame.rgba.length);
    for (let y = 0; y < full.height; y++) for (let x = 0; x < full.width; x++) {
      const p = (y * full.width + x) * 4, add = x >= w.x && x < w.x + w.width && y >= w.y && y < w.y + w.height ? 0.04 : 0;
      for (let c = 0; c < 3; c++) out[p + c] = encode(Math.min(1, decode(frame.rgba[p + c]) + add));
      out[p + 3] = 255;
    }
    pair[1] = { ...frame, rgba: out };
  }
  return { ...full, frames: pair };
}

export function sloped() {
  const base = sample(), clean = [0, 1, 2, 3, 4, 5, 6, 8];
  const boosted = levelingWindows.recheck[0];
  const frames = clean.map((from, index) => {
    const amp = index === 0 ? 0.012 : index === 1 ? -0.012 : 0;
    const boost = index === 7 ? { ...boosted, amount: 0.04 } : null;
    const offset = index === 2 ? 0.09 : 0.02;
    return { ...base.frames[from], id: `夜曝 ${String(index + 1).padStart(2, '0')}`, rgba: ramp(base.frames[from].rgba, base.width, base.height, amp, offset, boost) };
  });
  return { ...base, frames, dark: base.dark, leveling: { enabled: true, reference: levelingWindows.reference, recheck: levelingWindows.recheck, quality: levelingWindows.quality } };
}

export function sample() {
  const frames = Array.from({ length: 16 }, (_, t) => ({ id: `夜曝 ${String(t + 1).padStart(2, '0')}`, exposure: 6, rgba: synthetic((x, y) => {
    if (hot(x, y)) return [238, 84, 111];
    const hill = 109 + 5 * Math.sin(x * 0.03) + 3 * Math.cos(x * 0.16);
    if (y > hill) return [10, 14, 22];
    const glow = t === 7 ? 91 + 34 * Math.cos((x + y) * 0.026) : 0;
    const star = field(x, y, WIDTH, HEIGHT, t);
    return [18 + glow + star, 28 + glow + star * 0.9, 51 + glow + star * 0.85];
  }) }));
  const dark = [1, 2, 3].map(i => ({ id: `暗场 ${i}`, exposure: 6, rgba: synthetic((x, y) => hot(x, y) ? [209, 80, 102] : [7 + i, 8 + i, 9 + i]) }));
  return { width: WIDTH, height: HEIGHT, reference: 6, frames, dark };
}
