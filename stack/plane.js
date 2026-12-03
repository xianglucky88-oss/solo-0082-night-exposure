import { decode } from './srgb.js';
export function plane(rgba, size) {
  if (!(rgba instanceof Uint8ClampedArray) || rgba.length !== size * 4) throw Error('帧数据与画幅不符');
  const values = new Float32Array(size * 3);
  for (let i = 0; i < size; i++) {
    if (rgba[i * 4 + 3] !== 255) throw Error('曝光帧和暗场必须完全不透明');
    for (let c = 0; c < 3; c++) values[i * 3 + c] = decode(rgba[i * 4 + c]);
  }
  return values;
}
