import { layout } from './layout.js';
import { MAX_FRAMES } from './limits.js';
import { frame } from './frame.js';
import { darkRate } from './dark.js';
import { hotMask } from './hot-mask.js';
import { correctLegacy, correctTempered } from './correct.js';
import { calibrateDarks, readoutError } from './temperature.js';
import { seconds } from './exposure.js';
import { measure } from './quality.js';
export function createRun(input) {
  const dimensions = layout(input.width, input.height);
  const reference = seconds(input.reference);
  if (!Array.isArray(input.frames) || !input.frames.length || input.frames.length > MAX_FRAMES || !Array.isArray(input.dark) || input.dark.length > 8) throw Error('需要 1–32 张曝光、0–8 张暗场');
  const temperatureMode = Boolean(input.calibration);
  const frames = input.frames.map((p, i) => frame(p, dimensions.size, i, temperatureMode));
  if (new Set(frames.map(p => p.id)).size !== frames.length) throw Error('曝光帧名称须唯一');
  const dark = darkRate(input.dark.map((p, i) => frame(p, dimensions.size, i, temperatureMode)), dimensions.size * 3);
  const hot = hotMask(dark);
  if (!temperatureMode) {
    const corrected = frames.map(p => correctLegacy(p, dark, reference));
    return { ...dimensions, mode: 'legacy', reference, darkCount: input.dark.length, hot, corrected, quality: corrected.map(p => measure(p, hot)) };
  }
  if (!input.dark.length) throw Error('温度标定模式至少需要一组暗场');
  const darkFrames = input.dark.map((p, i) => frame(p, dimensions.size, i, true));
  const calibration = calibrateDarks(darkFrames, dimensions.size, readoutError(input.calibration.error));
  const corrected = frames.map(p => correctTempered(p, calibration, reference));
  return { ...dimensions, mode: 'temperature', reference, darkCount: input.dark.length, hot, dark, calibration, corrected, quality: corrected.map(p => measure(p, hot)) };
}
