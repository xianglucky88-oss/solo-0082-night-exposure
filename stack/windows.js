// 固定天区网格里的校准小窗：星窗与旁边的背景窗，均为像素坐标上的矩形。
export function windowPixels(win, width, height) {
  for (const name of ['x', 'y', 'w', 'h']) {
    if (!Number.isInteger(win[name])) throw Error('小窗坐标和边长必须为整数');
  }
  if (win.w < 1 || win.h < 1 || win.x < 0 || win.y < 0 || win.x + win.w > width || win.y + win.h > height) {
    throw Error('小窗越界或为空');
  }
  const pixels = [];
  for (let dy = 0; dy < win.h; dy++) for (let dx = 0; dx < win.w; dx++) pixels.push((win.y + dy) * width + win.x + dx);
  return pixels;
}

// 窗内任一色通道出现饱和或热像素即视为受污染。
export function windowDirty(pixels, hot, clip) {
  for (const p of pixels) if (hot[p] || clip[p]) return true;
  return false;
}

// 背景窗逐色中位数：取样于扣暗场、尚未按参考时长归一的线性颜色。
export function backgroundMedian(pixels, darkSub) {
  const channels = [[], [], []];
  for (const p of pixels) for (let c = 0; c < 3; c++) channels[c].push(darkSub[p * 3 + c]);
  const sorted = values => {
    const copy = values.slice().sort((a, b) => a - b);
    const half = Math.floor(copy.length / 2);
    return copy.length % 2 ? copy[half] : (copy[half - 1] + copy[half]) / 2;
  };
  return channels.map(sorted);
}

// 星窗通量：暗场校正后的线性亮度（三色合计）减去按星窗面积折算的背景中位亮度。
// 每个像素的背景为逐色中位之和，再乘以星窗像素数。
// 任一小窗受污染或扣背景后通量不为正时，由调用方仅排除这一颗校准星。
export function measureStar(starPixels, bgPixels, darkSub, hot, clip) {
  const background = backgroundMedian(bgPixels, darkSub);
  const backgroundPerPixel = background.reduce((sum, value) => sum + value, 0);
  let flux = 0;
  for (const p of starPixels) for (let c = 0; c < 3; c++) flux += darkSub[p * 3 + c];
  flux -= backgroundPerPixel * starPixels.length;
  const dirty = windowDirty(starPixels, hot, clip) || windowDirty(bgPixels, hot, clip);
  return { flux, background, valid: !dirty && flux > 0, dirty };
}
