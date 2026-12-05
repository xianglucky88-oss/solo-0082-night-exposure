import { luminance } from './luminance.js';
export function winner(frames, index, strikes) {
  let chosen = null, brightness = -Infinity, eligible = 0;
  for (const frame of frames) {
    if (frame.clip[index]) continue;
    if (strikes?.get(frame.order)?.has(index)) continue; // 已确认的飞机像素排出竞争
    eligible++;
    const light = luminance(frame.rgb, index * 3);
    if (light > brightness) { chosen = frame; brightness = light; }
  }
  return { chosen, eligible };
}
