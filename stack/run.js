import { layout } from './layout.js';
import { MAX_FRAMES } from './limits.js';
import { frame } from './frame.js';
import { darkRate } from './dark.js';
import { hotMask } from './hot-mask.js';
import { correct } from './correct.js';
import { seconds } from './exposure.js';
import { prepare } from './config.js';

export function createRun(input, options = {}) {
  const dimensions = layout(input.width, input.height);
  const reference = seconds(input.reference);
  if (!Array.isArray(input.frames) || !input.frames.length || input.frames.length > MAX_FRAMES || !Array.isArray(input.dark) || input.dark.length > 8) throw Error('需要 1–32 张曝光、0–8 张暗场');
  const frames = input.frames.map((p, i) => frame(p, dimensions.size, i));
  if (new Set(frames.map(p => p.id)).size !== frames.length) throw Error('曝光帧名称须唯一');
  const dark = darkRate(input.dark.map((p, i) => frame(p, dimensions.size, i)), dimensions.size * 3);
  const hot = hotMask(dark);
  const corrected = frames.map(p => ({ ...correct(p, dark, reference), ...dimensions, hot }));
  const run = prepare({ ...dimensions, reference, darkCount: input.dark.length, hot, corrected }, Object.hasOwn(options, 'leveling') ? options : input);
  return run;
}
