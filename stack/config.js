import { leveling } from './leveling.js';
import { measure } from './quality.js';

export const LEVELING_OFF = Object.freeze({ enabled: false });

export function settings(input = {}) {
  const raw = input.leveling ?? LEVELING_OFF;
  if (!raw || raw.enabled === false) return { enabled: false, config: null };
  if (raw.enabled !== true) throw Error('背景校平开关须为开或关');
  return { enabled: true, config: raw };
}

// 在已选校平配置下为新运行建立校平帧与逐帧质检数据。
export function prepare(run, input) {
  const chosen = settings(input);
  if (!chosen.enabled) {
    return { ...run, leveling: null, spec: null, corrected: run.corrected.map(frame => ({ ...frame, flat: null })), quality: run.corrected.map(frame => measure(frame, run.hot)) };
  }
  const result = leveling(run, chosen.config);
  return {
    ...run,
    spec: result.spec,
    corrected: result.frames,
    quality: result.frames.map(frame => measure(frame, run.hot, result.spec))
  };
}
