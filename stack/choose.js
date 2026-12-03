import { luminance } from './luminance.js';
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
