import { MAX_SECONDS } from './limits.js';
export function seconds(value) {
  if (!Number.isFinite(value) || value < 0.25 || value > MAX_SECONDS) throw Error(`曝光时间须为 0.25–${MAX_SECONDS} 秒`);
  return value;
}
export const exposureGain = (reference, captured) => reference / captured;
