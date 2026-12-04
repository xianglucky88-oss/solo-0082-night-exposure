import { windowSpec } from './windows.js';
import { levelFrame } from './background.js';

// 校平帧：逐像素减去平面（above），再加回该通道的平坦背景基准得到显示色（flat）。
// above 保留负值，用于跨帧竞争；flat 不低于 0，用于成片颜色。
export function flatten(frame, leveling) {
  const flat = new Float32Array(frame.rgb.length);
  const above = new Float32Array(frame.rgb.length);
  const { width } = frame;
  const model = leveling.model, base = leveling.base;
  for (let p = 0; p < frame.size; p++) {
    const x = p % width, y = Math.floor(p / width);
    for (let c = 0; c < 3; c++) {
      const at = p * 3 + c;
      above[at] = frame.rgb[at] - (model[c][0] + model[c][1] * x + model[c][2] * y);
      flat[at] = Math.max(0, above[at] + base[c]);
    }
  }
  return { ...frame, flat, above, leveling };
}

export function leveling(run, config) {
  const spec = windowSpec(config, run.width, run.height);
  const frames = run.corrected.map(frame => {
    const report = levelFrame(frame, spec);
    return report.passed ? flatten(frame, report) : { ...frame, flat: null, leveling: report };
  });
  return { spec, frames };
}

