import { luminance } from './luminance.js';

// 按原始曝光线性亮度竞争；平局（含负值）保留导入次序较早的帧。
export function winner(frames, index) {
  let chosen = null, brightness = -Infinity, eligible = 0;
  for (const frame of frames) {
    if (frame.clip[index]) continue;
    eligible++;
    const light = luminance(frame.rgb, index * 3);
    if (light > brightness) { chosen = frame; brightness = light; }
  }
  return { chosen, eligible };
}

// 校平后按各帧高出当地背景的线性亮度竞争；同分保留导入次序较早的帧。
export function levelWinner(frames, index) {
  let chosen = null, excess = -Infinity, eligible = 0;
  for (const frame of frames) {
    if (frame.clip[index]) continue;
    eligible++;
    const light = luminance(frame.above, index * 3);
    if (light > excess) { chosen = frame; excess = light; }
  }
  return { chosen, eligible };
}
