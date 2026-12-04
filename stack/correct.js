import { exposureGain } from './exposure.js';
import { saturationMask } from './clip.js';
import { bracketCalibration, DARK_CURRENT_LIMIT } from './temperature.js';

// 温度模式下亮片像素无资格的原因码。
export const ELIGIBILITY_REASON = {
  outOfRange: 'out-of-range',          // 超出已登记温度范围，禁止外推
  invalidCalibration: 'invalid-calibration', // 紧邻登记组对某颜色无可行解或证据不齐
  darkCurrentLimit: 'dark-current-limit'     // 无法保证各颜色暗电流均不超过 0.009/秒
};
export const REASON_LABEL = {
  'out-of-range': '超出已登记温度范围',
  'invalid-calibration': '紧邻温度组标定无效',
  'dark-current-limit': '无法保证暗电流不超过每秒 0.009',
  'unsaturated-single': '有效证据只覆盖一个曝光时长',
  'unsaturated-none': '没有未饱和暗场证据',
  infeasible: '同一组非负参数无法解释全部暗场'
};

// 原方式：暗场中位数速率直接扣除，关闭温度模式时行为保持不变。
export function correctLegacy(frame, dark, reference) {
  const gain = exposureGain(reference, frame.exposure);
  return { ...frame, clip: saturationMask(frame.raw), rgb: frame.raw.map((value, i) => Math.max(0, value - dark[i] * frame.exposure) * gain) };
}

function interpolateChannel(bracket, index, weight) {
  const { low, high, exact } = bracket;
  if (exact) {
    return {
      bias: low.group.bias[index], rate: low.group.rate[index],
      bLo: low.group.bLo[index], bHi: low.group.bHi[index],
      dLo: low.group.dLo[index], dHi: low.group.dHi[index]
    };
  }
  const mix = key => (1 - weight) * low.group[key][index] + weight * high.group[key][index];
  return { bias: mix('bias'), rate: mix('rate'), bLo: mix('bLo'), bHi: mix('bHi'), dLo: mix('dLo'), dHi: mix('dHi') };
}

// 供像素检查复算某像素三个颜色实际采用的扣暗依据。
export function basisAt(frame, calibration, pixel) {
  const bracket = bracketCalibration(calibration, frame.temperature);
  if (!bracket) return null;
  const weight = bracket.exact ? 0 : (frame.temperature - bracket.low.temperature) / (bracket.high.temperature - bracket.low.temperature);
  const channels = [];
  for (let c = 0; c < 3; c++) {
    const index = pixel * 3 + c;
    const lowInvalid = bracket.low.group.status[index] ? bracket.low.group.reasons[index] : null;
    const highInvalid = bracket.high.group.status[index] ? bracket.high.group.reasons[index] : null;
    const fit = lowInvalid || highInvalid
      ? null
      : interpolateChannel(bracket, index, weight);
    channels.push({ color: c, lowInvalid, highInvalid, weight, bracket: bracket.exact ? null : { low: bracket.low.temperature, high: bracket.high.temperature }, fit });
  }
  return { bracket, weight, channels, exposure: frame.exposure, error: calibration.error };
}

export function correctTempered(frame, calibration, reference) {
  const size = frame.raw.length / 3;
  const clip = saturationMask(frame.raw);
  const gain = exposureGain(reference, frame.exposure);
  const rgb = new Float32Array(size * 3);
  const subtracted = new Float32Array(size * 3);
  const eligible = new Uint8Array(size);
  const reason = new Array(size).fill(null);
  const bracket = bracketCalibration(calibration, frame.temperature);
  if (!bracket) {
    return { ...frame, mode: 'temperature', clip, rgb, subtracted, eligible, reason: new Array(size).fill(ELIGIBILITY_REASON.outOfRange), basis: null };
  }
  const weight = bracket.exact ? 0 : (frame.temperature - bracket.low.temperature) / (bracket.high.temperature - bracket.low.temperature);
  for (let p = 0; p < size; p++) {
    let blocked = null;
    const params = [];
    for (let c = 0; c < 3; c++) {
      const index = p * 3 + c;
      if (bracket.low.group.status[index] || bracket.high.group.status[index]) {
        blocked = ELIGIBILITY_REASON.invalidCalibration;
        break;
      }
      const fit = interpolateChannel(bracket, index, weight);
      if (fit.dHi > DARK_CURRENT_LIMIT) {
        blocked = ELIGIBILITY_REASON.darkCurrentLimit;
        break;
      }
      params.push({ c, fit });
    }
    if (blocked) {
      reason[p] = blocked;
      continue;
    }
    eligible[p] = 1;
    for (const { c, fit } of params) {
      const index = p * 3 + c;
      const darkValue = fit.bias + fit.rate * frame.exposure;
      subtracted[index] = darkValue;
      rgb[index] = Math.max(0, frame.raw[index] - darkValue) * gain;
    }
  }
  return { ...frame, mode: 'temperature', clip, rgb, subtracted, eligible, reason, bracket: bracket.exact ? null : { low: bracket.low.temperature, high: bracket.high.temperature, weight } };
}
