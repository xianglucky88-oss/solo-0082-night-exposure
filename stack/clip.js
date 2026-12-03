export function saturationMask(raw) {
  return Uint8Array.from({ length: raw.length / 3 }, (_, p) => Number(Math.max(raw[p * 3], raw[p * 3 + 1], raw[p * 3 + 2]) >= 0.99));
}
