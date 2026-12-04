import { encode } from '../stack/srgb.js';

// 测试用合成帧：线性亮度 -> sRGB RGBA，所有像素不透明。
export function makeFrame(width, height, paint) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = encode(Math.min(1, Math.max(0, paint(x, y))));
      const p = (y * width + x) * 4;
      rgba[p] = value; rgba[p + 1] = value; rgba[p + 2] = value; rgba[p + 3] = 255;
    }
  }
  return rgba;
}

export const flat = level => () => level;

// 沿水平方向画一条长度 len、亮度 amp 的拖线，锚点为像素 (cx, cy) 的中心。
export function paintLine(cx, cy, len, amp) {
  const half = Math.floor(len / 2);
  return (x, y) => {
    if (y !== cy) return 0;
    return Math.abs(x - cx) <= half ? amp : 0;
  };
}

// 侧散：主拖线之外，在中心线两侧 ±2、±3 像素处放平行条（四条）。
// amp 为条带总亮度，主带占 32%、四条侧带各占 17%，使至少六成信号均匀分到两侧。
export function paintSideSpread(cx, cy, len, amp) {
  const half = Math.floor(len / 2);
  const levels = { [cy]: amp * 0.32 };
  for (const off of [-3, -2, 2, 3]) levels[cy + off] = amp * 0.17;
  return (x, y) => (Math.abs(x - cx) > half ? 0 : (levels[y] ?? 0));
}

// 纵向异常：在预计线段两端之外 2–3 像素处继续延伸，至少六成信号落在端区。
// amp 为绝对亮度，中心段取 18%、端像素取 55%，二者在 sRGB 8bit 下编码可区分。
// 纵向异常：中心段占据 |dx| <= half 的像素；端像素严格为越过端线后的第 2、3 个像素，
// 即 |dx| = half+2、half+3。端区 4 像素更亮，使其质量占总量六成以上。
export function paintLongitudinal(cx, cy, len, amp) {
  const half = Math.floor(len / 2);
  return (x, y) => {
    if (y !== cy) return 0;
    const d = Math.abs(x - cx);
    if (d === half + 2 || d === half + 3) return amp * 0.95;
    if (d <= half) return amp * 0.1;
    return 0;
  };
}

export function combine(...paints) {
  return (x, y) => paints.reduce((sum, paint) => sum + paint(x, y), 0);
}
