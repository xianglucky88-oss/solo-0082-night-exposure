// 从场次 run 与测量片配置中提取计时观测。
//
// 读数口径（题目硬性规定）：
//   * 读取扣除暗场后、尚未按参考曝光时长归一的线性亮度；
//   * 标量亮度沿用全项目的线性 luminance 权重；
//   * 减去同帧天空窗内有效像素的中位亮度，负值保留参与比较；
//   * 原片截断（饱和）像素与暗场热像素不作测量；
//   * 天空窗没有有效像素的片整片刻出；
//   * 只保留几何上收到过正双线性权重的有效星迹像素。
import { median } from '../median.js';
import { buildPieces, weightedTime } from './track.js';

export function darkSubtractedLuminance(run, frame) {
  const plane = new Float64Array(run.size);
  const rate = run.darkRate;
  for (let p = 0; p < run.size; p++) {
    const at = p * 3;
    const r = frame.raw[at] - rate[at] * frame.exposure;
    const g = frame.raw[at + 1] - rate[at + 1] * frame.exposure;
    const b = frame.raw[at + 2] - rate[at + 2] * frame.exposure;
    plane[p] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return plane;
}

export function skyWindowPixels(sky, width, height, valid) {
  const x0 = Math.max(0, Math.floor(sky.x));
  const y0 = Math.max(0, Math.floor(sky.y));
  const x1 = Math.min(width, Math.ceil(sky.x + sky.width));
  const y1 = Math.min(height, Math.ceil(sky.y + sky.height));
  const pixels = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = y * width + x;
      if (valid(p)) pixels.push(p);
    }
  }
  return pixels;
}

export function extractSheet(run, config) {
  if (!config || typeof config !== 'object') throw Error('测量片配置缺失');
  const frame = Number.isInteger(config.frameIndex) ? run.corrected[config.frameIndex]
    : run.corrected.find(f => f.id === config.frameId);
  if (!frame) throw Error(`测量片引用的原片不存在：${config.frameIndex ?? config.frameId}`);
  if (!Number.isFinite(config.open)) throw Error(`测量片 ${config.id ?? ''} 的开门时刻无效`);
  if (!Number.isFinite(config.flux) || config.flux <= 0) throw Error(`测量片 ${config.id ?? ''} 的线性通量率须为正数`);
  if (!Number.isFinite(config.error) || config.error < 0) throw Error(`测量片 ${config.id ?? ''} 的绝对亮度误差须为非负数`);
  if (!config.sky || ![config.sky.x, config.sky.y, config.sky.width, config.sky.height].every(Number.isFinite) || config.sky.width <= 0 || config.sky.height <= 0) {
    throw Error(`测量片 ${config.id ?? ''} 的天空窗矩形无效`);
  }
  const close = config.open + frame.exposure;
  const track = config.track;
  if (!Array.isArray(track) || track.length < 2) throw Error(`测量片 ${config.id ?? ''} 缺少带时刻轨迹折线`);
  const eps = 1e-6 * Math.max(1, Math.abs(config.open), Math.abs(close));
  if (Math.abs(track[0].t - config.open) > eps || Math.abs(track[track.length - 1].t - close) > eps) {
    throw Error(`测量片 ${config.id ?? ''} 的轨迹折线须从开门时刻 ${config.open} 延伸到关门时刻 ${close}（开门 + 原曝光 ${frame.exposure}s）`);
  }

  const darkLum = darkSubtractedLuminance(run, frame);
  const validPixel = p => !run.hot[p] && !frame.clip[p];
  const skyPixels = skyWindowPixels(config.sky, run.width, run.height, validPixel);
  if (!skyPixels.length) {
    return {
      id: config.id ?? frame.id, frameId: frame.id, frameIndex: run.corrected.indexOf(frame),
      status: 'no-sky', open: config.open, close, exposure: frame.exposure,
      flux: config.flux, error: config.error, sky: { ...config.sky }, skyPixelCount: 0,
      skyMedian: null, pixels: [], pieces: [],
    };
  }
  const skyMedian = median(skyPixels.map(p => darkLum[p]));
  const pieces = buildPieces(track);

  const candidates = [];
  for (let y = 0; y < run.height; y++) {
    for (let x = 0; x < run.width; x++) {
      const p = y * run.width + x;
      if (!validPixel(p)) continue;
      const kfull = weightedTime(pieces, x, y, config.open, close);
      if (kfull <= 0) continue; // 只保留实际收到过正权重的星迹像素
      candidates.push({ x, y, p, value: darkLum[p] - skyMedian, kfull });
    }
  }

  return {
    id: config.id ?? frame.id, frameId: frame.id, frameIndex: run.corrected.indexOf(frame),
    status: 'measured', open: config.open, close, exposure: frame.exposure,
    flux: config.flux, error: config.error, track, pieces,
    sky: { ...config.sky }, skyPixelCount: skyPixels.length, skyMedian,
    pixels: candidates, cellKernels: null, prefixes: null,
  };
}
