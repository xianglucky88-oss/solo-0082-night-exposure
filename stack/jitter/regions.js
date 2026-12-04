// 区域级裁决与退选掩膜。
// 一个区只要有有效的异常窗口，或可用证据少于两个窗口，就排除这张原片的该区；
// 同帧别处区域仍可使用。退选掩膜同时挡住天空取样与最亮像素选片，且强制保留不能填回。
import { diagnoseWindow } from './diagnostics.js';

export function diagnoseRegions(frame, regions, width, hot) {
  return regions.map(region => {
    const windows = region.windows.map(win => diagnoseWindow(frame, win, width, hot));
    const usable = windows.filter(w => w.status === 'normal' || w.status === 'borderline');
    const anomaly = windows.find(w => w.status === 'anomaly') ?? null;
    let excluded = false;
    let reason = null;
    if (anomaly) {
      excluded = true;
      reason = `异常窗口 ${anomaly.id}（${anomaly.reason}）`;
    } else if (usable.length < 2) {
      excluded = true;
      reason = `可用证据仅 ${usable.length} 个窗口，少于两个`;
    }
    return { id: region.id, x: region.x, y: region.y, width: region.width, height: region.height,
      windows, usableCount: usable.length, excluded, reason };
  });
}

export function jitterMask(width, height, decisions) {
  const mask = new Uint8Array(width * height);
  for (const region of decisions) {
    if (!region.excluded) continue;
    for (let y = region.y; y < region.y + region.height; y++) {
      for (let x = region.x; x < region.x + region.width; x++) mask[y * width + x] = 1;
    }
  }
  return mask;
}

// 汇总全部帧：返回按帧 id 的诊断结果，以及每帧的退选掩膜（未配置抖动的帧为零掩膜）。
export function buildJitter(corrected, hot, configByFrame, width, height) {
  const diagnostics = new Map();
  const masks = new Map();
  for (const frame of corrected) {
    const regions = configByFrame.get(frame.id);
    if (!regions) {
      masks.set(frame.order, new Uint8Array(width * height));
      continue;
    }
    const decisions = diagnoseRegions(frame, regions, width, hot);
    diagnostics.set(frame.id, decisions);
    masks.set(frame.order, jitterMask(width, height, decisions));
  }
  return { diagnostics, masks };
}
