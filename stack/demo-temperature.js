import { encode } from './srgb.js';

const WIDTH = 32, HEIGHT = 24;
const SPECIAL_X = 7, SPECIAL_Y = 5;
const SPECIAL = SPECIAL_Y * WIDTH + SPECIAL_X;
const EPSILON = 0.015; // 整组暗场统一的线性读数误差，允许同一像素存在多组可行标定值

// 每个登记温度、每个通道的真值参数 [读出值 b, 每秒暗电流 d]。
// 普通像素暗电流远低于 0.009/秒；特殊像素 25°C 红通道的可行区间上沿越过上限，
// 因而 22°C 亮片在该颜色无法保证暗电流不超过 0.009/秒。
const NORMAL = {
  10: { 0: [0.012, 0.0010], 1: [0.014, 0.0012], 2: [0.016, 0.0014] },
  25: { 0: [0.015, 0.0020], 1: [0.017, 0.0022], 2: [0.019, 0.0024] }
};
const SPECIAL_PARAMS = {
  10: { 0: [0.020, 0.0020], 1: [0.020, 0.0020], 2: [0.020, 0.0020] },
  // 红通道暗电流贴近 0.009/秒：读数误差使可行区间上沿越过上限，22°C 插值后无法保证。
  25: { 0: [0.030, 0.0080], 1: [0.025, 0.0030], 2: [0.025, 0.0030] }
};

function linearRgba(paint) {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const linear = paint(x, y);
    rgba.set([...linear.map(encode), 255], 4 * (y * WIDTH + x));
  }
  return rgba;
}
// 在两个登记温度之间（之外）按温度比例取真值参数，仅用于合成亮片原始读数。
function trueParams(pixel, temperature, channel) {
  const set = pixel === SPECIAL ? SPECIAL_PARAMS : NORMAL;
  const low = set[10][channel], high = set[25][channel];
  const w = (temperature - 10) / 15;
  return [low[0] + (high[0] - low[0]) * w, low[1] + (high[1] - low[1]) * w];
}
function darkRgba(temperature, exposure, variant) {
  return linearRgba((x, y) => {
    const pixel = y * WIDTH + x;
    return [0, 1, 2].map(c => {
      const [bias, rate] = paramsAt(pixel, temperature, c);
      // 制造可由多组 (b, d) 解释的读数：同点多帧的小幅扰动全部落在统一误差内。
      return bias + rate * exposure + 0.004 * Math.sin(variant * 1.7 + c + pixel * 0.03);
    });
  });
}
function paramsAt(pixel, temperature, channel) {
  return pixel === SPECIAL ? SPECIAL_PARAMS[temperature][channel] : NORMAL[temperature][channel];
}
function lightRgba(temperature, exposure, seed) {
  return linearRgba((x, y) => {
    const pixel = y * WIDTH + x;
    return [0, 1, 2].map(c => {
      const [bias, rate] = trueParams(pixel, temperature, c);
      const sky = 0.10 + 0.01 * c + 0.002 * Math.sin((pixel + seed) * 0.5);
      const star = pixel === SPECIAL ? 0.12 + seed * 0.03 : 0;
      const value = sky + star + bias + rate * exposure;
      return Math.min(0.9, value);
    });
  });
}

// 同点暗场：两个登记温度，每个温度两个不同曝光时长，允许多组标定值。
function darks() {
  const items = [];
  let order = 0;
  for (const temperature of [10, 25]) {
    for (const exposure of [4, 12]) {
      for (const variant of [0, 1]) {
        items.push({ id: `暗场 ${temperature}°C ${exposure}s-${variant + 1}`, exposure, temperature, rgba: darkRgba(temperature, exposure, order) });
        order++;
      }
    }
  }
  return items;
}

// 同点三张亮片：两张可用且时长不同；第三张较热（仍在登记范围内），
// 特殊像素红通道无法保证暗电流不超过 0.009/秒，手动纳入也不可贡献该像素。
function lights() {
  return [
    { id: '亮片 12°C 6s', exposure: 6, temperature: 12, rgba: lightRgba(12, 6, 0) },
    { id: '亮片 18°C 10s', exposure: 10, temperature: 18, rgba: lightRgba(18, 10, 1) },
    { id: '亮片 22°C 6s', exposure: 6, temperature: 22, rgba: lightRgba(22, 6, 2) }
  ];
}

export function temperatureSample() {
  return {
    width: WIDTH, height: HEIGHT, reference: 6,
    frames: lights(),
    dark: darks(),
    calibration: { error: EPSILON },
    special: { x: SPECIAL_X, y: SPECIAL_Y, pixel: SPECIAL, epsilon: EPSILON }
  };
}
export { SPECIAL, EPSILON };
