import { luminance } from './luminance.js';
export function winner(frames, index) {
  let chosen = null, brightness = -Infinity, eligible = 0;
  for (const frame of frames) {
    if (frame.clip[index]) continue;
    if (frame.eligible && !frame.eligible[index]) continue; // 标定无资格：手动纳入也不可贡献
    eligible++;
    const light = luminance(frame.rgb, index * 3);
    if (light > brightness) { chosen = frame; brightness = light; }
  }
  return { chosen, eligible };
}
