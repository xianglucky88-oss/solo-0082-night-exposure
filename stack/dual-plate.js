// 双轨分层的读片入口：只接受工作台现有暗场与曝光校正之后的线性 RGB 读数。
// 这里不再做任何暗场或曝光处理，只做形状、有限性与饱和/排除标记的登记。
// rgb 为 Float32Array，长度 = 宽 * 高 * 3，逐像素交错的线性 R,G,B。
// saturationThreshold 缺省时沿用全项目 0.99 的饱和判据（见 clip.js）。
// sourceBounds 可选：短片画幅小于长曝时给出其源矩形 {x0,y0,x1,y1}（相对该帧自身坐标原点），
// 框外视为无参考覆盖，对齐后形成移动空边，不循环补入。
export const DEFAULT_SATURATION = 0.99;

export function plate(input, width, height) {
  if (!input || typeof input.id !== 'string' || !input.id.trim()) throw Error('片源名称不能为空');
  const size = width * height;
  if (!(input.rgb instanceof Float32Array) || input.rgb.length !== size * 3) throw Error(`片源 ${input.id} 的线性 RGB 与画幅不符`);
  const rgb = input.rgb;
  for (let i = 0; i < rgb.length; i++) if (!Number.isFinite(rgb[i])) throw Error(`片源 ${input.id} 含非有限线性读数`);
  const excluded = input.excluded instanceof Uint8Array && input.excluded.length === size
    ? input.excluded.slice()
    : new Uint8Array(size);
  const coverage = new Uint8Array(size).fill(1);
  if (input.sourceBounds) {
    const b = input.sourceBounds;
    if (![b.x0, b.y0, b.x1, b.y1].every(Number.isInteger) || b.x1 < b.x0 || b.y1 < b.y0) throw Error(`片源 ${input.id} 的源画幅无效`);
    coverage.fill(0);
    for (let y = Math.max(0, b.y0); y <= Math.min(height - 1, b.y1); y++) {
      for (let x = Math.max(0, b.x0); x <= Math.min(width - 1, b.x1); x++) coverage[y * width + x] = 1;
    }
  }
  const threshold = input.saturationThreshold ?? DEFAULT_SATURATION;
  // 饱和按该片自己的读数判定；校正放大不会改写这里（原始判据由上游保证）。
  const clip = new Uint8Array(size);
  for (let p = 0; p < size; p++) {
    if (excluded[p] || !coverage[p]) continue;
    clip[p] = Number(Math.max(rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]) >= threshold);
  }
  return { id: input.id, width, height, rgb, excluded, clip, coverage };
}
