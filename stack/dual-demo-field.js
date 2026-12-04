// 双轨分层的合成验收场景：一张长曝主片（已暗场校正的线性读数）与两张同机位、
// 各含一条轨的短曝参考（曝光为主片一半，带横纵整像素偏移）。
// 全部数值直接构造在线性域，短片亮度由 exposureScale 体现，校正读数由调用方读片入口承接。
export const WIDTH = 48;
export const HEIGHT = 36;

// 确定性噪声，保证验收可复算。
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gaussian = rand => {
  let u = 0; let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

export const BG = [0.08, 0.1, 0.14];
export const NOISE = 0.0025;
export const EXPOSURE_SCALE = 0.5;

// 几何与关键像素（长曝坐标）。轨一为 y=12 的水平带（x=8..44），
// 轨二为 x=22 的竖直带（y=4..33），交叉区为 x=20..24、y=12 一行。
export const geometry = {
  trail1Row: 12,
  trail2Col: 22,
  trail1X: [8, 44],
  trail2Y: [4, 33],
  cross: { x0: 20, x1: 24, y: 12 },
  crossPixel: [21, 12],          // 三色归属各不相同的交点
  zeroBluePixel: [22, 12],       // 两参考蓝通道均无信号、主片蓝仍存在
  mainSaturated: [23, 12],       // 主片红通道饱和
  mainExcluded: [9, 12],         // 主片原有排除，落轨一单轨区
  ref2Saturated: [22, 20],       // 短片二在该像素饱和（对齐后落轨二竖带单轨区）
  ref1Excluded: [23, 12],        // 短片一原有排除（与主片饱和点同位）
  missingRef1: [8, 12],          // 短片一源画幅右移后，水平带左端长曝点无源像素
  missingRef2: [22, 33],         // 短片二底端截短上移后，竖带底端长曝点无源像素
  backgroundWindow: { x0: 30, y0: 2, x1: 34, y1: 6 },
  // 强弱对调的两组定标窗，均落在各自单轨支持区（交叉区 x=20..24 之外）。
  calibrationA: [
    { x0: 26, y0: 12, x1: 28, y1: 12 },  // 轨一：红强绿弱
    { x0: 22, y0: 24, x1: 22, y1: 26 }   // 轨二：绿强红弱
  ],
  calibrationB: [
    { x0: 36, y0: 12, x1: 38, y1: 12 },  // 轨一：中性
    { x0: 22, y0: 28, x1: 22, y1: 30 }   // 轨二：中性
  ],
  shifts: [[4, 0], [-2, -2]],
  // 短片画幅比长曝小。短片一有效列对齐后从长曝 x=11 起，使水平带左端 x=8..10 落空；
  // 短片二底端截短，使竖带下端落空。两者源矩形都完整覆盖上方背景窗（长曝 30..34）。
  sourceBounds: [
    { x0: 7, y0: 0, x1: WIDTH - 1, y1: HEIGHT - 1 },
    { x0: 0, y0: 0, x1: WIDTH - 1, y1: HEIGHT - 4 }
  ]
};

function makeCanvas() {
  return { rgb: new Float32Array(WIDTH * HEIGHT * 3), excluded: new Uint8Array(WIDTH * HEIGHT) };
}

// 交叉关键像素的“真值”信号（去背景后、主片曝光尺度）。
const keyMix = {
  [geometry.crossPixel.join(',')]: { t1: [0.3, 0.05, 0.12], t2: [0.08, 0.24, 0.18] },
  [geometry.zeroBluePixel.join(',')]: { t1: [0.3, 0.05, 0], t2: [0.08, 0.24, 0] },
  [geometry.mainSaturated.join(',')]: { t1: [0.3, 0.05, 0.12], t2: [0.08, 0.24, 0.18] }
};
const keyPoints = [geometry.crossPixel, geometry.zeroBluePixel, geometry.mainSaturated];

// 在某张画布上按“长曝归属”铺设一条轨；targetShift 给出该画布对齐到长曝的位移，
// 因此源坐标 = 长曝坐标 - targetShift。不属于该画布的轨不绘制（该参考只含一条轨）。
function paintTrail(canvas, whichTrail, targetShift, scale, rand) {
  const [dx, dy] = targetShift;
  const paint = (lx, ly, color) => {
    const x = lx - dx;
    const y = ly - dy;
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return; // 移出画幅即空边，不补
    const p = y * WIDTH + x;
    for (let c = 0; c < 3; c++) canvas.rgb[p * 3 + c] += color[c] * scale;
  };
  if (whichTrail === 1) {
    for (let lx = geometry.trail1X[0]; lx <= geometry.trail1X[1]; lx++) paint(lx, geometry.trail1Row, [0.3, 0.3, 0.3]);
  } else {
    for (let ly = geometry.trail2Y[0]; ly <= geometry.trail2Y[1]; ly++) paint(geometry.trail2Col, ly, [0.22, 0.22, 0.22]);
  }
}

function paintField(mainCanvas, refCanvases, rand) {
  const canvases = [mainCanvas, refCanvases[0], refCanvases[1]];
  const scales = [1, EXPOSURE_SCALE, EXPOSURE_SCALE];
  // 背景噪声底。
  canvases.forEach((canvas, i) => {
    for (let p = 0; p < WIDTH * HEIGHT; p++) {
      canvas.rgb.set(BG.map(value => Math.max(0, value * scales[i] + gaussian(rand) * NOISE)), p * 3);
    }
  });
  // 主片含两条轨（位移为 0）；每张短片只含自己那条轨，按各自位移反向铺设。
  paintTrail(mainCanvas, 1, [0, 0], 1, rand);
  paintTrail(mainCanvas, 2, [0, 0], 1, rand);
  paintTrail(refCanvases[0], 1, geometry.shifts[0], EXPOSURE_SCALE, rand);
  paintTrail(refCanvases[1], 2, geometry.shifts[1], EXPOSURE_SCALE, rand);
  // 关键像素精确铺设，覆盖通用轨色。
  for (const [kx, ky] of keyPoints) {
    const p = ky * WIDTH + kx;
    if (mainCanvas.rgb.some(v => v > 0.98)) { /* 饱和点稍后由 paintKeyPixels 统一处理 */ }
    for (const canvas of canvases) canvas.rgb.fill(0, p * 3, p * 3 + 3);
  }
}

function paintKeyPixels(mainCanvas, refCanvases) {
  const putAt = (canvas, x, y, color) => {
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
    canvas.rgb.set(color, (y * WIDTH + x) * 3);
  };
  const put = (canvas, x, y, parts, scale, opts = {}) => {
    const color = BG.map((bg, c) => bg * scale + parts.t1[c] * scale + parts.t2[c] * scale);
    if (opts.blue === 0 && !opts.keepBackgroundBlue) color[2] = 0;
    if (opts.saturateRed) color[0] = 1;
    putAt(canvas, x, y, color);
  };
  for (const [lx, ly] of keyPoints) {
    const mix = keyMix[`${lx},${ly}`];
    const blueZero = lx === geometry.zeroBluePixel[0];
    // 主片：两路真值叠加在真实背景上；主片饱和点红通道截断。
    put(mainCanvas, lx, ly, mix, 1, { blue: blueZero ? 0 : undefined, keepBackgroundBlue: true, saturateRed: lx === geometry.mainSaturated[0] });
    // 参考一只含轨一、参考二只含轨二，按各自位移在源坐标铺设；零蓝点同样不铺蓝。
    const [s1x, s1y] = [lx - geometry.shifts[0][0], ly - geometry.shifts[0][1]];
    const [s2x, s2y] = [lx - geometry.shifts[1][0], ly - geometry.shifts[1][1]];
    putAt(refCanvases[0], s1x, s1y, BG.map((bg, c) => bg * EXPOSURE_SCALE + mix.t1[c] * EXPOSURE_SCALE * (blueZero && c === 2 ? 0 : 1)));
    putAt(refCanvases[1], s2x, s2y, BG.map((bg, c) => bg * EXPOSURE_SCALE + mix.t2[c] * EXPOSURE_SCALE * (blueZero && c === 2 ? 0 : 1)));
  }
}

// 定标窗坐标以长曝为准；短片带偏移，铺设时按各自位移反向映射到源坐标，
// 保证对齐后参考信号正好落在长曝定标窗内。
function shiftedRect(rect, shift) {
  return { x0: rect.x0 - shift[0], x1: rect.x1 - shift[0], y0: rect.y0 - shift[1], y1: rect.y1 - shift[1] };
}

// 定标窗：A 组对调强弱（轨一红强绿弱，轨二绿强红弱），B 组中性。
function paintCalibration(refCanvases, mainCanvas) {
  const groups = [
    { rects: geometry.calibrationA, trails: [[0.5, 0.12, 0.2], [0.1, 0.48, 0.2]] },
    { rects: geometry.calibrationB, trails: [[0.3, 0.3, 0.3], [0.22, 0.22, 0.22]] }
  ];
  for (const group of groups) {
    group.rects.forEach((rect, t) => {
      const trail = group.trails[t];
      for (let y = rect.y0; y <= rect.y1; y++) for (let x = rect.x0; x <= rect.x1; x++) {
        const p = y * WIDTH + x;
        mainCanvas.rgb.set(BG.map((bg, c) => bg + trail[c]), p * 3);
      }
      // 归属参考 t 在源坐标铺设；另一参考的同窗区域只保留背景。
      const own = shiftedRect(rect, geometry.shifts[t]);
      const other = shiftedRect(rect, geometry.shifts[t ^ 1]);
      for (let y = own.y0; y <= own.y1; y++) for (let x = own.x0; x <= own.x1; x++) {
        if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) continue;
        const p = y * WIDTH + x;
        refCanvases[t].rgb.set(BG.map((bg, c) => bg * EXPOSURE_SCALE + trail[c] * EXPOSURE_SCALE), p * 3);
      }
      for (let y = other.y0; y <= other.y1; y++) for (let x = other.x0; x <= other.x1; x++) {
        if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) continue;
        const p = y * WIDTH + x;
        refCanvases[t ^ 1].rgb.set(BG.map(bg => bg * EXPOSURE_SCALE), p * 3);
      }
    });
  }
}

function supportMasks() {
  const m1 = new Uint8Array(WIDTH * HEIGHT);
  const m2 = new Uint8Array(WIDTH * HEIGHT);
  for (let x = geometry.trail1X[0]; x <= geometry.trail1X[1]; x++) m1[geometry.trail1Row * WIDTH + x] = 1;
  for (let y = geometry.trail2Y[0]; y <= geometry.trail2Y[1]; y++) m2[y * WIDTH + geometry.trail2Col] = 1;
  // 交叉行上 x=20..24 两轨都支持（掩膜本身已在该点同时为 1，这里仅显式声明）。
  for (let x = geometry.cross.x0; x <= geometry.cross.x1; x++) {
    m1[geometry.cross.y * WIDTH + x] = 1;
    m2[geometry.cross.y * WIDTH + x] = 1;
  }
  return [m1, m2];
}

export function sampleDual() {
  const rand = mulberry32(20261204);
  const mainCanvas = makeCanvas();
  const refCanvases = [makeCanvas(), makeCanvas()];
  paintField(mainCanvas, refCanvases, rand);
  paintKeyPixels(mainCanvas, refCanvases);
  paintCalibration(refCanvases, mainCanvas);

  // 标记排除与饱和。几何里存的是长曝坐标，标记要打在对应短片的源坐标上。
  const toSource = (point, shift) => [point[0] - shift[0], point[1] - shift[1]];
  const [mx, my] = geometry.mainExcluded;
  mainCanvas.excluded[my * WIDTH + mx] = 1;
  const [r1x, r1y] = toSource(geometry.ref1Excluded, geometry.shifts[0]);
  refCanvases[0].excluded[r1y * WIDTH + r1x] = 1;
  const [rsx, rsy] = toSource(geometry.ref2Saturated, geometry.shifts[1]);
  const sp = rsy * WIDTH + rsx;
  refCanvases[1].rgb[sp * 3] = 1; // 短片二红通道饱和（对齐后落在 ref2Saturated）

  const [support1, support2] = supportMasks();
  return {
    width: WIDTH,
    height: HEIGHT,
    main: { id: '长曝主片', rgb: mainCanvas.rgb, excluded: mainCanvas.excluded },
    references: [
      { id: '短片一·轨一', rgb: refCanvases[0].rgb, excluded: refCanvases[0].excluded, shift: geometry.shifts[0], sourceBounds: geometry.sourceBounds[0] },
      { id: '短片二·轨二', rgb: refCanvases[1].rgb, excluded: refCanvases[1].excluded, shift: geometry.shifts[1], sourceBounds: geometry.sourceBounds[1] }
    ],
    support: [support1, support2],
    calibration: geometry.calibrationA,
    calibrationAlt: geometry.calibrationB,
    backgroundWindow: geometry.backgroundWindow
  };
}
