export function sourceColor(index) {
  if (index < 0) return [16, 20, 28, 255];
  return [60 + index * 71 % 190, 70 + index * 91 % 175, 74 + index * 127 % 179, 255];
}
export function provenance(map) {
  const pixels = new Uint8ClampedArray(map.length * 4);
  map.forEach((value, pixel) => pixels.set(sourceColor(value), pixel * 4));
  return pixels;
}
