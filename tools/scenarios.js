import { sample } from '../stack/demo.js';
import { temperatureSample } from '../stack/demo-temperature.js';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { provenance } from '../stack/provenance.js';
import { trailPixels } from '../stack/preview.js';
const input = sample(), run = createRun(input);
const settings = { threshold: .09, overrides: new Map() };
const defaultResult = () => compose(run, settings);
export const scenarios = {
  capture() { return { frames: run.corrected.length, width: run.width, height: run.height, ordered: run.corrected.map(f => f.id) }; },
  darks() { return inspect(run, defaultResult(), 38, 32); },
  correction() { return { original: run.corrected[0].raw[0], corrected: run.corrected[0].rgb[0] }; },
  normalization() { const changed = createRun({ ...input, reference: 12 }); return { short: run.corrected[0].rgb[1], long: changed.corrected[0].rgb[1] }; },
  quality() { return defaultResult().verdict.filter(row => !row.included); },
  override() { const bad = run.corrected[7].id; return compose(run, { ...settings, overrides: new Map([[bad, true]]) }).verdict[7]; },
  blend() { const result = defaultResult(); return { status: result.status, pixels: trailPixels(result.rgb).length, used: new Set(result.source).size }; },
  provenance() { const result = defaultResult(); return { vertex: inspect(run, result, 15, 15), bytes: provenance(result.source).length }; },
  empty() { return summarize(run, compose(run, { ...settings, overrides: new Map(run.corrected.map(f => [f.id, false])) })); },
  summary() { return summarize(run, defaultResult()); },

  // ===== 按温度标定暗场（关闭该模式时上述原场景不受影响） =====
  'temp-calibration'() {
    const tempInput = temperatureSample();
    const tempRun = createRun(tempInput);
    const g10 = tempRun.calibration.table.get(10), g25 = tempRun.calibration.table.get(25);
    const p = tempInput.special.pixel;
    return {
      mode: tempRun.mode,
      readoutError: tempRun.calibration.error,
      registeredTemperatures: tempRun.calibration.temperatures,
      registeredGroups: tempRun.calibration.temperatures.map(t => ({
        temperature: t,
        darks: tempRun.calibration.table.get(t).darks,
        distinctExposures: [...new Set(tempRun.calibration.table.get(t).evidence.map(d => d.exposure))]
      })),
      // 同一像素同一颜色允许多组标定值：可行区间不是单点。
      specialPixel: {
        x: tempInput.special.x, y: tempInput.special.y,
        redAt10: { chosen: { bias: g10.bias[p * 3], rate: g10.rate[p * 3] }, feasibleRate: [g10.dLo[p * 3], g10.dHi[p * 3]], multipleSolutions: g10.dHi[p * 3] - g10.dLo[p * 3] > 1e-9 },
        redAt25: { chosen: { bias: g25.bias[p * 3], rate: g25.rate[p * 3] }, feasibleRate: [g25.dLo[p * 3], g25.dHi[p * 3]], guaranteedBelow009: Boolean(g25.safe[p * 3]) }
      }
    };
  },
  'temp-compose'() {
    const tempRun = createRun(temperatureSample());
    const result = compose(tempRun, { threshold: .95, overrides: new Map() });
    const p = temperatureSample().special.pixel;
    return {
      status: result.status,
      frames: tempRun.corrected.map(f => ({ id: f.id, temperature: f.temperature, exposure: f.exposure, eligibleAtSpecial: Boolean(f.eligible[p]), reason: f.reason[p] })),
      winnerAtSpecial: result.source[p],
      // 两张可用亮片时长不同。
      usableExposures: tempRun.corrected.filter(f => f.eligible[p]).map(f => f.exposure)
    };
  },
  'temp-gate'() {
    const tempInput = temperatureSample();
    const tempRun = createRun(tempInput);
    // 手动纳入较热亮片。
    const forced = compose(tempRun, { threshold: .95, overrides: new Map([[tempRun.corrected[2].id, true]]) });
    const p = tempInput.special.pixel;
    const point = inspect(tempRun, forced, tempInput.special.x, tempInput.special.y);
    const hot = point.frames.find(f => f.temperature === 22);
    const winner = point.frames.find(f => f.id === point.source);
    return {
      winner: point.source,
      hotFrameStillBlockedAtPixel: !hot.eligible,
      hotFrameReason: hot.reason,
      hotFrameNotClipped: !hot.clipped, // 并非原片过曝，纯粹是暗电流保证不成立
      hotFrameContributesElsewhere: forced.source.filter(v => v === 2).length,
      winnerSubtraction: winner.subtraction,
      winnerBasis: winner.basis
    };
  },
  'temp-bounds'() {
    const base = temperatureSample();
    // 越界亮片：不允许外推或借远处温度。
    const outside = structuredClone(base);
    outside.frames = [{ ...base.frames[0], temperature: 4, id: '过冷亮片 4°C' }];
    const runOutside = createRun(outside);
    // 夹在无效组旁：25°C 组只剩单一曝光时长，整组无效，不能越过它借用。
    const broken = structuredClone(base);
    broken.dark = broken.dark.filter(d => !(d.temperature === 25 && d.exposure === 12));
    const runBroken = createRun(broken);
    const g25 = runBroken.calibration.table.get(25);
    return {
      outOfRange: { eligiblePixels: runOutside.corrected[0].eligible.reduce((a, b) => a + b, 0), reason: runOutside.corrected[0].reason[0] },
      invalidGroup: {
        reason: [...new Set(g25.reasons.filter(Boolean))],
        frameBetweenGroups: { id: runBroken.corrected[1].id, eligible: runBroken.corrected[1].eligible.reduce((a, b) => a + b, 0), reason: runBroken.corrected[1].reason[0] }
      },
      noBorrowing: '无效组与越界温度均不产生扣暗值，相关像素留空'
    };
  },
  'temp-legacy'() {
    // 关闭温度模式：不带 calibration，走原来的中位数暗场方式。
    const temp = temperatureSample();
    const legacyInput = {
      width: temp.width, height: temp.height, reference: temp.reference,
      frames: temp.frames.map(f => ({ id: f.id, exposure: f.exposure, rgba: f.rgba })),
      dark: temp.dark.map(d => ({ id: d.id, exposure: d.exposure, rgba: d.rgba }))
    };
    const legacyRun = createRun(legacyInput);
    const tempRun = createRun(temp);
    return {
      legacyMode: legacyRun.mode,
      temperatureMode: tempRun.mode,
      legacyCorrectedSample: legacyRun.corrected[0].rgb[0],
      temperatureCorrectedSample: tempRun.corrected[0].rgb[0]
    };
  }
};
