import { MAX_SIDE } from './limits.js';
export function layout(width, height) {
  if (![width, height].every(n => Number.isInteger(n) && n >= 8 && n <= MAX_SIDE)) throw Error(`影像每边须为 8–${MAX_SIDE} 像素`);
  return { width, height, size: width * height };
}
