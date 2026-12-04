export function normalizeWeights(input, size) {
  if (input === null || input === undefined) return null;
  const values = Array.isArray(input) || ArrayBuffer.isView(input) ? input : null;
  if (!values || typeof values.length !== 'number') {
    throw Error('地景权重须为与画幅等长的 0–1 数组');
  }
  if (values.length !== size) throw Error('地景权重图须与曝光画幅像素数一致');
  const weights = new Float64Array(size);
  for (let p = 0; p < size; p++) {
    const weight = Number(values[p]);
    if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
      throw Error('地景权重须为 0–1 之间的数值');
    }
    weights[p] = weight;
  }
  return weights;
}

export function weightsFromRgba(rgba, size) {
  if (!(rgba instanceof Uint8ClampedArray) || rgba.length !== size * 4) {
    throw Error('地景权重图数据与画幅不符');
  }
  const weights = new Float64Array(size);
  for (let p = 0; p < size; p++) {
    const at = p * 4;
    weights[p] = (0.2126 * rgba[at] + 0.7152 * rgba[at + 1] + 0.0722 * rgba[at + 2]) / 255;
  }
  return weights;
}
