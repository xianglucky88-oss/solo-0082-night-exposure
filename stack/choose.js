import { luminance } from './luminance.js';
// 逐像素最亮选片。clip：原始饱和像素永久出局；
// masks：按帧 order 索引的局部抖动退选掩膜表，强制保留也不能让退选区域重新参与选片。
export function winner(frames, index, masks = null) {
  let chosen = null, brightness = -Infinity, eligible = 0;
  for (const frame of frames) {
    if (frame.clip[index] || (masks && masks.get(frame.order)?.[index])) continue;
    eligible++;
    const light = luminance(frame.rgb, index * 3);
    if (light > brightness) { chosen = frame; brightness = light; }
  }
  return { chosen, eligible };
}
