import { encode } from './srgb.js';
export function sourceColor(index) {
  if (index < 0) return [16, 20, 28, 255];
  return [60 + index * 71 % 190, 70 + index * 91 % 175, 74 + index * 127 % 179, 255];
}
export function provenance(map) {
  const pixels = new Uint8ClampedArray(map.length * 4);
  map.forEach((value, pixel) => pixels.set(sourceColor(value), pixel * 4));
  return pixels;
}
// 时标成片的来源视图：每像素染成折算亮度最高的有贡献色带的颜色
export function bandPixels(result) {
  const bandCount = result.plan.bands.length;
  const size = result.assignFrame.length / bandCount;
  const pixels = new Uint8ClampedArray(size * 4);
  for (let p = 0; p < size; p++) {
    let best = -1, weight = -Infinity;
    for (let band = 0; band < bandCount; band++) {
      if (result.assignFrame[p * bandCount + band] < 0) continue;
      const value = result.assignBrightness[p * bandCount + band];
      if (value > weight) { weight = value; best = band; }
    }
    if (best < 0) pixels.set(sourceColor(-1), p * 4);
    else pixels.set([...result.plan.bands[best].color.map(encode), 255], p * 4);
  }
  return pixels;
}
