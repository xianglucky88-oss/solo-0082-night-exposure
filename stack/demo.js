import { field } from './demo-field.js';
const WIDTH = 192, HEIGHT = 128;
function synthetic(paint) {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) rgba.set([...paint(x, y), 255], 4 * (y * WIDTH + x));
  return rgba;
}
const hot = (x, y) => (x === 38 && y === 32) || (x === 149 && y === 84);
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
