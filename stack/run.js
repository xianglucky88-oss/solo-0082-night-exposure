import { layout } from './layout.js';
import { MAX_FRAMES } from './limits.js';
import { frame } from './frame.js';
import { darkRate } from './dark.js';
import { hotMask } from './hot-mask.js';
import { correct } from './correct.js';
import { seconds } from './exposure.js';
import { measure } from './quality.js';
import { parseJitter } from './jitter/config.js';
import { buildJitter } from './jitter/regions.js';
export function createRun(input) {
  const dimensions = layout(input.width, input.height);
  const reference = seconds(input.reference);
  if (!Array.isArray(input.frames) || !input.frames.length || input.frames.length > MAX_FRAMES || !Array.isArray(input.dark) || input.dark.length > 8) throw Error('需要 1–32 张曝光、0–8 张暗场');
  const frames = input.frames.map((p, i) => frame(p, dimensions.size, i));
  if (new Set(frames.map(p => p.id)).size !== frames.length) throw Error('曝光帧名称须唯一');
  const dark = darkRate(input.dark.map((p, i) => frame(p, dimensions.size, i)), dimensions.size * 3);
  const hot = hotMask(dark);
  const corrected = frames.map(p => correct(p, dark, reference));
  const jitterConfig = parseJitter(input.jitter, frames.map(p => p.id), dimensions.width, dimensions.height);
  const jitter = buildJitter(corrected, hot, jitterConfig, dimensions.width, dimensions.height);
  const quality = corrected.map(p => measure(p, hot, jitter.masks.get(p.order)));
  return { ...dimensions, reference, darkCount: input.dark.length, hot, corrected, quality,
    jitterConfig, jitterDiagnostics: jitter.diagnostics, jitterMasks: jitter.masks };
}
