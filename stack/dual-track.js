import { plate } from './dual-plate.js';
import { shiftReference } from './dual-shift.js';
import { backgroundOf, subtractBackground } from './dual-background.js';
import { fitScale } from './dual-calibrate.js';
import { allocateChannel } from './dual-allocate.js';
import { asMask, countMask } from './dual-mask.js';

// 像素级分离状态。
export const STATUS = {
  OUTSIDE: 0,        // 不在任何轨的支持区
  SINGLE_1: 1,       // 仅轨一支持
  SINGLE_2: 2,       // 仅轨二支持
  CROSS: 3,          // 两轨交叉且已逐色拆分
  INSEPARABLE: 4,    // 饱和/排除导致无法分离，整像素保留原片
  MISSING_REF: 5     // 需要的参考落在移动后空边，无参考不补，整像素保留原片
};

export class DeliveryError extends Error {}

// 输入：
// {
//   width, height,
//   main: { id, rgb, excluded?, saturationThreshold? },      // 已暗场校正的长曝线性读数
//   references: [
//     { id, rgb, shift:[dx,dy], excluded?, saturationThreshold? },  // 各含一条轨的短曝
//     { ... }
//   ],
//   support: [region1, region2],      // 两条轨各自的像素支持区（长曝坐标）
//   calibration: [window1, window2],  // 各自位于单轨区的亮度定标窗
//   backgroundWindow: region          // 不含轨的背景窗
// }
export function buildDualTrack(input) {
  const { width, height } = input;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw Error('画幅无效');
  const size = width * height;

  const main = plate(input.main, width, height);
  if (!Array.isArray(input.references) || input.references.length !== 2) throw Error('双轨分层需要两张单轨短曝参考');
  const refs = input.references.map((entry, index) => {
    if (!Array.isArray(entry.shift) || entry.shift.length !== 2) throw Error(`参考 ${index + 1} 缺少横纵整像素位移`);
    const source = plate(entry, width, height);
    return shiftReference(source, width, height, entry.shift[0], entry.shift[1]);
  });

  const support = input.support.map(region => asMask(region, width, height));
  if (support.some(mask => countMask(mask) === 0)) throw Error('两条轨都必须给出非空支持区');
  const calibration = input.calibration.map(region => asMask(region, width, height));
  // 定标窗必须落在各自的单轨区。
  for (const t of [0, 1]) {
    const other = t ^ 1;
    for (let p = 0; p < size; p++) if (calibration[t][p] && (!support[t][p] || support[other][p])) throw Error('定标窗必须位于对应轨的单轨支持区');
  }
  const backgroundWindow = asMask(input.backgroundWindow, width, height);
  if (countMask(backgroundWindow) === 0) throw Error('背景窗不能为空');

  // 三张片分别在背景窗求逐通道中位数；任一帧无有效背景即不交付。
  const plates = [main, refs[0], refs[1]];
  const backgrounds = plates.map(p => backgroundOf(p, backgroundWindow));
  if (backgrounds.some(bg => bg === null)) throw new DeliveryError('存在帧在背景窗内没有覆盖且未排除的有效点，无法估计背景，不交付双轨成品');

  const mainSignal = subtractBackground(main, backgrounds[0]);
  const refSignals = refs.map((ref, i) => subtractBackground(ref, backgrounds[i + 1]));

  // 每条轨在自己的定标窗拟合非负比例；没有可拟合的非零参考即不交付。
  const scales = [0, 1].map(t => fitScale(mainSignal, refs[t], refSignals[t], calibration[t]));
  if (scales.some(k => k === null)) throw new DeliveryError('某条轨在定标窗内没有可拟合的非零参考，不交付双轨成品');

  const layer1 = new Float32Array(size * 3);
  const layer2 = new Float32Array(size * 3);
  const base = new Float32Array(size * 3);
  const status = new Uint8Array(size);

  for (let p = 0; p < size; p++) {
    const s1 = support[0][p] === 1;
    const s2 = support[1][p] === 1;
    const mainBlocked = main.excluded[p] || main.clip[p];

    if (!s1 && !s2) {
      status[p] = STATUS.OUTSIDE;
      for (let c = 0; c < 3; c++) base[p * 3 + c] = main.rgb[p * 3 + c];
      continue;
    }

    if (!s1 || !s2) {
      // 单轨支持区。
      const t = s1 ? 0 : 1;
      const ref = refs[t];
      const layer = t === 0 ? layer1 : layer2;
      status[p] = t === 0 ? STATUS.SINGLE_1 : STATUS.SINGLE_2;
      if (mainBlocked) {
        status[p] = STATUS.INSEPARABLE;
        for (let c = 0; c < 3; c++) base[p * 3 + c] = main.rgb[p * 3 + c];
        continue;
      }
      if (!ref.coverage[p]) {
        // 移动后空边：该轨支持处缺参考，原像素留在底图，不循环补入。
        status[p] = STATUS.MISSING_REF;
        for (let c = 0; c < 3; c++) base[p * 3 + c] = main.rgb[p * 3 + c];
        continue;
      }
      if (ref.excluded[p] || ref.clip[p]) {
        status[p] = STATUS.INSEPARABLE;
        for (let c = 0; c < 3; c++) base[p * 3 + c] = main.rgb[p * 3 + c];
        continue;
      }
      for (let c = 0; c < 3; c++) {
        const actual = mainSignal[p * 3 + c];
        // 该通道有参考信号才把去背景值分给该轨；零参照通道留在底图。
        if (refSignals[t][p * 3 + c] > 0) layer[p * 3 + c] = actual;
        base[p * 3 + c] = Math.max(0, main.rgb[p * 3 + c] - layer[p * 3 + c]);
      }
      continue;
    }

    // 两支持区交叉处。
    if (mainBlocked) {
      status[p] = STATUS.INSEPARABLE;
      for (let c = 0; c < 3; c++) base[p * 3 + c] = main.rgb[p * 3 + c];
      continue;
    }
    if (!refs[0].coverage[p] || !refs[1].coverage[p]) {
      status[p] = STATUS.MISSING_REF;
      for (let c = 0; c < 3; c++) base[p * 3 + c] = main.rgb[p * 3 + c];
      continue;
    }
    if (refs[0].excluded[p] || refs[1].excluded[p] || refs[0].clip[p] || refs[1].clip[p]) {
      status[p] = STATUS.INSEPARABLE;
      for (let c = 0; c < 3; c++) base[p * 3 + c] = main.rgb[p * 3 + c];
      continue;
    }

    status[p] = STATUS.CROSS;
    for (let c = 0; c < 3; c++) {
      const actual = mainSignal[p * 3 + c]; // 逐色保存长曝实际去背景值
      const a = scales[0] * refSignals[0][p * 3 + c];
      const b = scales[1] * refSignals[1][p * 3 + c];
      const share = allocateChannel(actual, a, b);
      layer1[p * 3 + c] = share.a;
      layer2[p * 3 + c] = share.b;
      // 两参考该色均无信号时 share.base 携带实际值留给底图；否则底图为背景分量。
      base[p * 3 + c] = Math.max(0, main.rgb[p * 3 + c] - share.a - share.b);
    }
  }

  return {
    width, height, size,
    backgrounds,
    scales,
    status,
    base,
    layers: [layer1, layer2],
    mainSignal,
    refSignals,
    alignedReferences: refs,
    support,
    calibration,
    backgroundWindow
  };
}

// 按开关逐像素复合回原暗场校正结果（线性 RGB 加回）。
export function render(result, switches = { trail1: true, trail2: true }) {
  const on = [switches.trail1 !== false, switches.trail2 !== false];
  const rgb = new Float32Array(result.size * 3);
  for (let i = 0; i < rgb.length; i++) {
    let value = result.base[i];
    if (on[0]) value += result.layers[0][i];
    if (on[1]) value += result.layers[1][i];
    rgb[i] = Math.max(0, value);
  }
  return rgb;
}

// 点查：核对某像素的实际归属与判定依据。
export function inspectDual(result, x, y) {
  if (![x, y].every(Number.isInteger) || x < 0 || x >= result.width || y < 0 || y >= result.height) throw Error('点查坐标超出画幅');
  const p = y * result.width + x;
  const channels = ['r', 'g', 'b'].map((name, c) => ({
    channel: name,
    actual: result.mainSignal[p * 3 + c],
    reference: [result.refSignals[0][p * 3 + c], result.refSignals[1][p * 3 + c]],
    predicted: [result.scales[0] * result.refSignals[0][p * 3 + c], result.scales[1] * result.refSignals[1][p * 3 + c]],
    layers: [result.layers[0][p * 3 + c], result.layers[1][p * 3 + c]],
    base: result.base[p * 3 + c]
  }));
  return { x, y, status: Object.keys(STATUS).find(key => STATUS[key] === result.status[p]), channels, scales: result.scales };
}

export function statusCounts(result) {
  const counts = Object.fromEntries(Object.keys(STATUS).map(key => [key, 0]));
  for (const code of result.status) counts[Object.keys(STATUS).find(key => STATUS[key] === code)]++;
  return counts;
}
