// 按温度标定暗场：对每个登记温度、每个像素、每个颜色通道，
// 仅用未饱和暗场证据寻找同一组非负读出值 b 与每秒暗电流 d，
// 使 |b + d·曝光秒数 − 暗场读数| 不超过组内统一的线性读数误差。
import { clipPolygon, containsPoint, leastSquares, nearestPoint, polygonExtremes } from './polygon.js';

export const DARK_CURRENT_LIMIT = 0.009; // 每秒；无法保证不超过即整像素排除
const SATURATION = 0.99;

// 单通道无资格的原因码。
export const CAL_REASON = {
  none: null,
  unsaturatedSingle: 'unsaturated-single', // 有效证据只覆盖一个曝光时长
  unsaturatedNone: 'unsaturated-none',     // 没有未饱和证据
  infeasible: 'infeasible'                 // 同一组非负参数无法解释全部证据
};

export function temperatureCelsius(value) {
  if (!Number.isFinite(value) || value < -60 || value > 80) throw Error('温度须为 −60–80 摄氏度');
  return value;
}
export function readoutError(value) {
  if (!Number.isFinite(value) || value < 0 || value > 0.5) throw Error('暗场线性读数误差须为 0–0.5');
  return value;
}

// 初始包围盒：非负约束下所有暗场读数给出的宽松上界，留一倍余量保证多边形不退化。
function initialBox(evidence) {
  let bMax = 1, dMax = 1e-6;
  for (const { t, y } of evidence) {
    bMax = Math.max(bMax, y);
    dMax = Math.max(dMax, y / t);
  }
  return [
    [0, 0],
    [bMax, 0],
    [bMax, dMax],
    [0, dMax]
  ];
}

// 由一组已确认有效的暗场证据建立参数多边形，并选一组可复算参数。
function fitChannel(evidence) {
  const exposures = new Set(evidence.map(e => e.t));
  if (exposures.size < 2) return { status: 'invalid', reason: CAL_REASON.unsaturatedSingle };
  let polygon = initialBox(evidence);
  for (const { t, y, error } of evidence) {
    // b + d·t <= y + error  ⇔  -b - t·d >= -(y+error)
    polygon = clipPolygon(polygon, -1, -t, -(y + error));
    if (!polygon.length) return { status: 'invalid', reason: CAL_REASON.infeasible };
    // b + d·t >= y - error
    polygon = clipPolygon(polygon, 1, t, y - error);
    if (!polygon.length) return { status: 'invalid', reason: CAL_REASON.infeasible };
  }
  if (!polygon.length) return { status: 'invalid', reason: CAL_REASON.infeasible };
  const unconstrained = leastSquares(evidence).map(v => Math.max(0, v));
  const chosen = containsPoint(polygon, unconstrained)
    ? unconstrained
    : nearestPoint(polygon, unconstrained);
  const { bLo, bHi, dLo, dHi } = polygonExtremes(polygon);
  return {
    status: 'valid',
    bias: chosen[0],
    rate: chosen[1],
    bLo, bHi, dLo, dHi,
    guaranteedSafe: dHi <= DARK_CURRENT_LIMIT
  };
}

// 标定一个登记温度组。darks 已带 exposure、temperature、raw、id。
function fitGroup(darks, size, error) {
  const channels = size * 3;
  const status = new Uint8Array(channels); // 0=valid，1=invalid
  const reasons = new Array(channels).fill(CAL_REASON.none);
  const bias = new Float32Array(channels);
  const rate = new Float32Array(channels);
  const bLo = new Float32Array(channels), bHi = new Float32Array(channels);
  const dLo = new Float32Array(channels), dHi = new Float32Array(channels);
  const safe = new Uint8Array(channels);
  // 先按曝光时长、帧序号排序，保证证据顺序可复算。
  const ordered = darks.slice().sort((a, b) => (a.exposure - b.exposure) || (a.order - b.order));
  for (let i = 0; i < channels; i++) {
    const evidence = [];
    for (const frame of ordered) {
      const y = frame.raw[i];
      if (y >= SATURATION) continue; // 饱和暗场不约束模型，也不计入有效证据
      evidence.push({ t: frame.exposure, y, error, frame: frame.id });
    }
    if (!evidence.length) {
      status[i] = 1;
      reasons[i] = CAL_REASON.unsaturatedNone;
      continue;
    }
    const fit = fitChannel(evidence);
    if (fit.status === 'invalid') {
      status[i] = 1;
      reasons[i] = fit.reason;
      continue;
    }
    bias[i] = fit.bias;
    rate[i] = fit.rate;
    bLo[i] = fit.bLo; bHi[i] = fit.bHi;
    dLo[i] = fit.dLo; dHi[i] = fit.dHi;
    safe[i] = Number(fit.guaranteedSafe);
  }
  return {
    status, reasons, bias, rate, bLo, bHi, dLo, dHi, safe,
    darks: ordered.map(f => f.id),
    evidence: ordered.map(f => ({ id: f.id, exposure: f.exposure }))
  };
}

// 输入暗场帧（含 temperature），按登记温度分组标定。
export function calibrateDarks(darkFrames, size, error) {
  readoutError(error);
  const groups = new Map();
  for (const frame of darkFrames) {
    const key = frame.temperature;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(frame);
  }
  const temperatures = [...groups.keys()].sort((a, b) => a - b);
  const table = new Map();
  for (const temperature of temperatures) {
    table.set(temperature, fitGroup(groups.get(temperature), size, error));
  }
  return { mode: 'temperature', error, temperatures, table };
}

// 找紧邻的两个有效登记温度；越界或夹着无效组则返回 null，绝不借用远处温度。
export function bracketCalibration(calibration, temperature) {
  const temps = calibration.temperatures;
  if (temperature < temps[0] || temperature > temps[temps.length - 1]) return null;
  for (let i = 0; i < temps.length; i++) {
    if (Math.abs(temps[i] - temperature) < 1e-9) {
      const group = calibration.table.get(temps[i]);
      return { exact: true, low: { temperature: temps[i], group }, high: { temperature: temps[i], group } };
    }
    if (temperature < temps[i]) {
      const lowTemp = temps[i - 1], highTemp = temps[i];
      const low = calibration.table.get(lowTemp), high = calibration.table.get(highTemp);
      return { exact: false, low: { temperature: lowTemp, group: low }, high: { temperature: highTemp, group: high } };
    }
  }
  return null;
}
