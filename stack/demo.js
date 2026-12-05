import { field } from './demo-field.js';
const WIDTH = 192, HEIGHT = 128;
const PLANE_FRAMES = [4, 5, 6, 7, 9, 10, 11]; // 夜曝 09 闪灯熄灭,考验略过一张曝光
export function planeAt(t) {
  const s = t - 4;
  return [26 + 17.5 * s, 93 - 6 * s + 1.5 * Math.sin(0.9 * s)];
}
const CROSS = planeAt(6); // 一颗星在夜曝 03 穿过飞机在夜曝 07 的位置,演示交叉处只扣原帧
function crossStar(t) {
  const cx = WIDTH * 0.54, cy = HEIGHT * 0.34, a = 0.13 * (t - 2);
  const dx = CROSS[0] - cx, dy = CROSS[1] - cy;
  return [cx + Math.cos(a) * dx - Math.sin(a) * dy, cy + Math.sin(a) * dx + Math.cos(a) * dy];
}
function synthetic(paint) {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) rgba.set([...paint(x, y), 255], 4 * (y * WIDTH + x));
  return rgba;
}
const hot = (x, y) => (x === 38 && y === 32) || (x === 149 && y === 84);
function planePixel(x, y, t) {
  if (t === 9 && y === 59 && x >= 113 && x <= 115) return [250, 238, 224]; // 诱饵亮斑,引诱出并列候选链
  if (!PLANE_FRAMES.includes(t)) return null;
  const [px, py] = planeAt(t);
  const [qx, qy] = planeAt(t + 0.5), [rx, ry] = planeAt(t - 0.5);
  const len = Math.hypot(qx - rx, qy - ry), ux = (qx - rx) / len, uy = (qy - ry) / len;
  for (let k = -2; k <= 2; k++)
    if (x === Math.round(px + k * ux) && y === Math.round(py + k * uy)) return k === 0 ? [253, 250, 244] : [246, 240, 232];
  return null;
}
export function sample() {
  const frames = Array.from({ length: 16 }, (_, t) => ({ id: `夜曝 ${String(t + 1).padStart(2, '0')}`, exposure: 6, start: t * 8, rgba: synthetic((x, y) => {
    if (hot(x, y)) return [238, 84, 111];
    const hill = 109 + 5 * Math.sin(x * 0.03) + 3 * Math.cos(x * 0.16);
    if (y > hill) return [10, 14, 22];
    const plane = planePixel(x, y, t);
    if (plane) return plane;
    const glow = t === 7 ? 91 + 34 * Math.cos((x + y) * 0.026) : 0;
    let star = field(x, y, WIDTH, HEIGHT, t);
    if (t >= 1 && t <= 3) {
      const [sx, sy] = crossStar(t);
      star += 210 * Math.exp(-(((x - sx) / (WIDTH / 2)) ** 2 + ((y - sy) / (HEIGHT / 2)) ** 2) / 0.00012);
    }
    return [18 + glow + star, 28 + glow + star * 0.9, 51 + glow + star * 0.85];
  }) }));
  const dark = [1, 2, 3].map(i => ({ id: `暗场 ${i}`, exposure: 6, rgba: synthetic((x, y) => hot(x, y) ? [209, 80, 102] : [7 + i, 8 + i, 9 + i]) }));
  return { width: WIDTH, height: HEIGHT, reference: 6, frames, dark };
}
export function planeTrail() {
  const at = t => planeAt(t).map(v => Math.round(v * 10) / 10);
  const mark = (t, role, n) => ({ id: `飞机-${n}`, frame: `夜曝 ${String(t + 1).padStart(2, '0')}`, x: at(t)[0], y: at(t)[1], radius: 2.5, role });
  return {
    limits: { minSpeed: 1.5, maxSpeed: 3.5, maxTurn: 20 },
    marks: [
      mark(4, 'anchor', 1), mark(5, 'candidate', 2), mark(6, 'candidate', 3), mark(7, 'candidate', 4),
      { id: '飞机-诱', frame: '夜曝 10', x: 114, y: 59, radius: 2.5, role: 'candidate' },
      mark(9, 'candidate', 6), mark(10, 'candidate', 7), mark(11, 'anchor', 8),
    ],
  };
}
