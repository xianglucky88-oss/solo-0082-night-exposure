export function sourceColor(index) {
  if (index < 0) return [16, 20, 28, 255];
  return [60 + index * 71 % 190, 70 + index * 91 % 175, 74 + index * 127 % 179, 255];
}
export function provenance(map) {
  const pixels = new Uint8ClampedArray(map.length * 4);
  map.forEach((value, pixel) => pixels.set(sourceColor(value), pixel * 4));
  return pixels;
}

// 权重模式下一个像素可能由两张原片按实际系数共同着色。
// 来源图用各来源标识色按同一实际贡献权重混合；精确曝光和系数由点查给出。
export function provenanceContributions(contributions) {
  const pixels = new Uint8ClampedArray(contributions.length * 4);
  for (let p = 0; p < contributions.length; p++) {
    const parts = contributions[p];
    if (!parts || parts.length === 0) {
      pixels.set(sourceColor(-1), p * 4);
      continue;
    }
    let red = 0, green = 0, blue = 0;
    for (const part of parts) {
      const color = sourceColor(part.index);
      red += color[0] * part.weight;
      green += color[1] * part.weight;
      blue += color[2] * part.weight;
    }
    pixels.set([
      Math.round(Math.min(255, Math.max(0, red))),
      Math.round(Math.min(255, Math.max(0, green))),
      Math.round(Math.min(255, Math.max(0, blue))),
      255
    ], p * 4);
  }
  return pixels;
}
