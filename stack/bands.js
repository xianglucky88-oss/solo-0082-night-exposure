export const MIN_BANDS = 2, MAX_BANDS = 8;
export function bandPlan(spec) {
  const list = spec?.bands;
  if (!Array.isArray(list) || list.length < MIN_BANDS || list.length > MAX_BANDS) throw Error(`需要 ${MIN_BANDS}–${MAX_BANDS} 条首尾相接的色带`);
  const bands = list.map((band, index) => {
    const start = Number(band?.start);
    if (!Number.isFinite(start)) throw Error(`色带 ${index + 1} 的开始时刻须为数值`);
    const color = band?.color;
    if (!Array.isArray(color) || color.length !== 3 || !color.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) throw Error(`色带 ${index + 1} 的线性颜色须在 0–1 之间`);
    return { start, color };
  });
  for (let index = 1; index < bands.length; index++) if (!(bands[index].start > bands[index - 1].start)) throw Error('色带开始时刻须严格递增');
  const end = Number(spec.end);
  if (!Number.isFinite(end) || !(end > bands[bands.length - 1].start)) throw Error('末条色带的结束时刻须晚于其开始时刻');
  return { bands: bands.map((band, index) => ({ start: band.start, end: index + 1 < bands.length ? bands[index + 1].start : end, color: band.color })) };
}
// 曝光区间与色带均按左闭右开处理：恰在色带开始时关门的曝光与该带没有重叠
export function overlap(open, close, band) {
  return Math.max(0, Math.min(close, band.end) - Math.max(open, band.start));
}
