// 把同机位短曝参考按长曝坐标下的横纵整像素位移搬过来。
// 位移约定：source 中的点 (x, y) 对齐到长曝坐标 (x + dx, y + dy)。
// 移动后落在画幅外的空边一律不循环补入：coverage=0，读数不参与任何估计。
export function shiftReference(source, width, height, dx, dy) {
  if (![dx, dy].every(Number.isInteger)) throw Error('参考位移必须是横纵整像素');
  const size = width * height;
  if (source.width !== width || source.height !== height) throw Error('参考片与长曝画幅须一致');
  const rgb = new Float32Array(size * 3);
  const coverage = new Uint8Array(size);
  const excluded = new Uint8Array(size);
  const clip = new Uint8Array(size);
  for (let sy = 0; sy < height; sy++) {
    const ty = sy + dy;
    if (ty < 0 || ty >= height) continue;
    for (let sx = 0; sx < width; sx++) {
      const tx = sx + dx;
      if (tx < 0 || tx >= width) continue;
      const sp = sy * width + sx;
      const tp = ty * width + tx;
      if (!source.coverage[sp]) continue; // 源画幅之外本身无参考，对齐后仍为空边
      rgb.set(source.rgb.subarray(sp * 3, sp * 3 + 3), tp * 3);
      coverage[tp] = 1;
      excluded[tp] = source.excluded[sp];
      clip[tp] = source.clip[sp];
    }
  }
  return { id: source.id, width, height, rgb, excluded, clip, coverage, shift: [dx, dy] };
}
