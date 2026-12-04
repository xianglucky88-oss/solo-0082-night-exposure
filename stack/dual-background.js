import { median } from './median.js';

// 各帧只在背景窗内、被该帧覆盖且未被排除的点上估计逐通道中位数背景。
// 饱和点不参与背景估计（避免被星弧点亮抬高背景）。
export function backgroundOf(plate, windowMask) {
  const channels = [[], [], []];
  for (let p = 0; p < windowMask.length; p++) {
    if (!windowMask[p]) continue;
    if (plate.coverage && !plate.coverage[p]) continue;
    if (plate.excluded[p] || plate.clip[p]) continue;
    for (let c = 0; c < 3; c++) channels[c].push(plate.rgb[p * 3 + c]);
  }
  if (channels.some(values => values.length === 0)) return null;
  return channels.map(values => median(values));
}

// 逐通道扣背景，负值按零处理；被扣去的实际分量仍保留在原片底图上（不在此处改写原片）。
// 原片低于估计背景时信号为 0，原值由底图保留。
export function subtractBackground(plate, background) {
  const signal = new Float32Array(plate.rgb.length);
  for (let i = 0; i < plate.rgb.length; i++) {
    signal[i] = Math.max(0, plate.rgb[i] - background[i % 3]);
  }
  return signal;
}
