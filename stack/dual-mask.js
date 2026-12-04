// 双轨分层所用的区域（长曝坐标）与像素掩膜工具。
// 区域用 {x0, y0, x1, y1} 表示闭区间矩形；点用 [x, y]。
export function regionMask(region, width, height) {
  const mask = new Uint8Array(width * height);
  const x0 = Math.max(0, Math.floor(region.x0));
  const y0 = Math.max(0, Math.floor(region.y0));
  const x1 = Math.min(width - 1, Math.floor(region.x1));
  const y1 = Math.min(height - 1, Math.floor(region.y1));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) mask[y * width + x] = 1;
  return mask;
}

export function pointMask(points, width, height) {
  const mask = new Uint8Array(width * height);
  for (const [x, y] of points) {
    if (![x, y].every(Number.isInteger) || x < 0 || x >= width || y < 0 || y >= height) throw Error('掩膜点超出画幅');
    mask[y * width + x] = 1;
  }
  return mask;
}

// 支持区允许直接给像素掩膜，或给矩形/点列表由这里转换。
export function asMask(region, width, height) {
  if (region instanceof Uint8Array) {
    if (region.length !== width * height) throw Error('像素掩膜与画幅不符');
    return region.slice();
  }
  if (Array.isArray(region)) return pointMask(region, width, height);
  if (region && Number.isInteger(region.x0)) return regionMask(region, width, height);
  throw Error('区域须为矩形、点列表或像素掩膜');
}

export function countMask(mask) {
  let total = 0;
  for (const value of mask) total += value;
  return total;
}
