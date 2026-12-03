const linearTable = Float32Array.from({ length: 256 }, (_, n) => {
  const color = n / 255;
  return color <= 0.04045 ? color / 12.92 : ((color + 0.055) / 1.055) ** 2.4;
});
export const decode = byte => linearTable[byte];
export function encode(value) {
  const color = Math.min(1, Math.max(0, value));
  return Math.round(255 * (color <= 0.0031308 ? 12.92 * color : 1.055 * color ** (1 / 2.4) - 0.055));
}
