// 局部抖动筛选演示：三张同机位原片，各自标注两个互不重叠区域，每区两个星点窗口。
// 亮片坏区出现侧向拖散，好区拖线正常；中片、暗片作为接替帧。
import { encode } from '../stack/srgb.js';

const W = 64, H = 48;
function rgba(paint) {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = encode(Math.min(1, Math.max(0, paint(x, y))));
    const p = (y * W + x) * 4;
    out[p] = v; out[p + 1] = v; out[p + 2] = v; out[p + 3] = 255;
  }
  return out;
}
// 水平拖线：锚点 (cx, cy) 为像素中心，长 len（偶数），半长 len/2。
const hLine = (cx, cy, len, amp) => (x, y) => (y === cy && Math.abs(x - cx) <= len / 2 ? amp : 0);
// 侧散：主带 32%，中心线两侧相隔 2–3 像素的四条平行带各 17%（合计 68%）。
const sideSpread = (cx, cy, len, amp) => (x, y) => {
  if (Math.abs(x - cx) > len / 2) return 0;
  if (y === cy) return amp * 0.32;
  if ([cy - 2, cy - 3, cy + 2, cy + 3].includes(y)) return amp * 0.17;
  return 0;
};
// 窗口偶数宽，几何中心列落在像素边界；length=6、半长 3，与像素中心偏移严格对齐。
const region = (id, x, y) => ({
  id, x, y, width: 24, height: 18,
  windows: [
    { id: `${id}-w1`, x: x + 1, y: y + 3, width: 10, height: 11, dx: 1, dy: 0, length: 6, background: 0.02, minBright: 1 },
    { id: `${id}-w2`, x: x + 13, y: y + 3, width: 10, height: 11, dx: 1, dy: 0, length: 6, background: 0.02, minBright: 1 },
  ],
});
const jitter = ['亮片', '中片', '暗片'].map(frame => ({ frame, regions: [region('坏区', 2, 2), region('好区', 2, 26)] }));

// 窗口中心列分别为 x+6、x+18，中心行为 y+8.5；拖线锚点取整数行 y+8。
const goodTrails = () => [hLine(8, 34, 6, 0.5), hLine(20, 34, 6, 0.5)];
const normalBad = () => [hLine(8, 10, 6, 0.5), hLine(20, 10, 6, 0.5)];
const spreadBad = () => [sideSpread(8, 10, 6, 0.5), sideSpread(20, 10, 6, 0.5)];
const bg = (top, base) => (x, y) => (y < 24 ? top : base);
const mix = (...parts) => (x, y) => parts.reduce((s, f) => s + f(x, y), 0);

export function jitterSample() {
  const frames = [
    { id: '亮片', exposure: 6, rgba: rgba(mix(bg(0.18, 0.04), ...spreadBad(), ...goodTrails())) },
    { id: '中片', exposure: 6, rgba: rgba(mix(bg(0.04, 0.02), ...normalBad(), ...goodTrails())) },
    { id: '暗片', exposure: 6, rgba: rgba(mix(bg(0.02, 0.02), ...normalBad(), ...goodTrails())) },
  ];
  return { width: W, height: H, reference: 6, frames, dark: [], jitter };
}
