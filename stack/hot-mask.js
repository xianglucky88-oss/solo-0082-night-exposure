import { DARK_CURRENT_LIMIT } from './temperature.js';
export const HOT_RATE = DARK_CURRENT_LIMIT;
export function hotMask(rate) {
  return Uint8Array.from({ length: rate.length / 3 }, (_, p) => Number(Math.max(rate[p * 3], rate[p * 3 + 1], rate[p * 3 + 2]) > HOT_RATE));
}
