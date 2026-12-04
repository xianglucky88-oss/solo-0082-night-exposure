// 局部抖动配置：每张参与原片可给若干互不重叠的矩形区域，
// 每区含两个以上互不重叠的星点窗口，并给出预计拖线方向、长度、线性背景与亮点下限。
import { integer, finite, normalize, rectsOverlap, rectContains } from './geometry.js';

function parseWindow(input, region, frameWidth, frameHeight) {
  if (!input || typeof input !== 'object') throw Error('星点窗口配置缺失');
  const x = integer(input.x, '窗口 x');
  const y = integer(input.y, '窗口 y');
  const width = integer(input.width, '窗口宽');
  const height = integer(input.height, '窗口高');
  if (width < 5 || height < 5) throw Error('星点窗口每边至少 5 像素，才能容纳中心带与两侧 2–3 像素条带');
  if (!rectContains(region, x, y) || !rectContains(region, x + width - 1, y + height - 1)) {
    throw Error('星点窗口必须完全落在所属矩形区域内');
  }
  if (x < 0 || y < 0 || x + width > frameWidth || y + height > frameHeight) throw Error('星点窗口超出画幅');
  const [ux, uy] = normalize(finite(input.dx, '拖线方向 dx'), finite(input.dy, '拖线方向 dy'));
  const length = finite(input.length, '预计拖线长度', { positive: true });
  const background = finite(input.background, '线性背景亮度');
  if (background < 0 || background > 1) throw Error('线性背景亮度应在 0–1 之间');
  const minBright = integer(input.minBright ?? 2, '可用亮点数下限');
  if (minBright < 1) throw Error('可用亮点数下限至少为 1');
  return { id: String(input.id ?? `窗口 ${x},${y}`), x, y, width, height, ux, uy, length, background, minBright };
}

function parseRegion(input, frameWidth, frameHeight) {
  if (!input || typeof input !== 'object') throw Error('抖动区域配置缺失');
  const x = integer(input.x, '区域 x');
  const y = integer(input.y, '区域 y');
  const width = integer(input.width, '区域宽');
  const height = integer(input.height, '区域高');
  if (width <= 0 || height <= 0) throw Error('抖动区域宽高必须为正');
  if (x < 0 || y < 0 || x + width > frameWidth || y + height > frameHeight) throw Error('抖动区域超出画幅');
  const region = { id: String(input.id ?? `区域 ${x},${y}`), x, y, width, height };
  if (!Array.isArray(input.windows) || input.windows.length < 2) throw Error(`区域 ${region.id} 至少要标注两个星点窗口`);
  const windows = input.windows.map(item => parseWindow(item, region, frameWidth, frameHeight));
  const ids = new Set();
  for (const win of windows) {
    if (ids.has(win.id)) throw Error(`区域 ${region.id} 内窗口标识重复：${win.id}`);
    ids.add(win.id);
  }
  for (let i = 0; i < windows.length; i++) {
    for (let j = i + 1; j < windows.length; j++) {
      if (rectsOverlap(windows[i], windows[j])) throw Error(`区域 ${region.id} 的星点窗口互不重叠：${windows[i].id} 与 ${windows[j].id}`);
    }
  }
  return { ...region, windows };
}

// 输入形如 [{ frame: '帧 id', regions: [...] }]；返回按帧 id 索引的映射。
export function parseJitter(input, frameIds, frameWidth, frameHeight) {
  if (input == null) return new Map();
  if (!Array.isArray(input)) throw Error('抖动筛选配置必须是数组');
  const byFrame = new Map();
  for (const entry of input) {
    if (!entry || typeof entry !== 'object' || typeof entry.frame !== 'string') throw Error('抖动配置项须包含帧 id');
    if (!frameIds.includes(entry.frame)) throw Error(`抖动配置引用了未知帧：${entry.frame}`);
    if (byFrame.has(entry.frame)) throw Error(`同一帧的抖动配置只能给出一次：${entry.frame}`);
    if (!Array.isArray(entry.regions) || !entry.regions.length) throw Error(`帧 ${entry.frame} 的抖动配置至少要含一个区域`);
    const regions = entry.regions.map(item => parseRegion(item, frameWidth, frameHeight));
    const ids = new Set();
    for (const region of regions) {
      if (ids.has(region.id)) throw Error(`帧 ${entry.frame} 内区域标识重复：${region.id}`);
      ids.add(region.id);
    }
    for (let i = 0; i < regions.length; i++) {
      for (let j = i + 1; j < regions.length; j++) {
        if (rectsOverlap(regions[i], regions[j])) {
          throw Error(`帧 ${entry.frame} 的抖动区域互不重叠：${regions[i].id} 与 ${regions[j].id}`);
        }
      }
    }
    byFrame.set(entry.frame, regions);
  }
  return byFrame;
}
