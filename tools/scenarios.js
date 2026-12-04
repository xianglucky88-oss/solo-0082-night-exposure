import { sample } from '../stack/demo.js';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { composeTimed } from '../stack/timed.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { provenance } from '../stack/provenance.js';
import { trailPixels } from '../stack/preview.js';
import { encode } from '../stack/srgb.js';
const input = sample(), run = createRun(input);
const settings = { threshold: .09, overrides: new Map() };
const defaultResult = () => compose(run, settings);
// 时标成片核对道具：8×8 画幅，测试像素在 (3, 3)，两条色带 [0,10) 与 [10,20)
const SIDE = 8, TX = 3, TY = 3;
const gray = value => { const byte = encode(value); return [byte, byte, byte]; };
function timedFrame(id, open, exposure, star) {
  const rgba = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let i = 0; i < SIDE * SIDE; i++) rgba.set([8, 8, 8, 255], i * 4);
  if (star) rgba.set([...star, 255], (TY * SIDE + TX) * 4);
  return { id, exposure, rgba, open };
}
const TIMED_PLAN = { bands: [{ start: 0, color: [1, 0, 0] }, { start: 10, color: [0, 0, 1] }], end: 20 };
function timedSetup(specs) {
  const timedRun = createRun({ width: SIDE, height: SIDE, reference: 20, frames: specs.map(({ open, ...frame }) => frame), dark: [] });
  const opens = new Map(specs.map((spec, index) => [timedRun.corrected[index].id, spec.open]).filter(([, open]) => open !== undefined));
  const timedSettings = { threshold: .09, overrides: new Map(), timed: { opens, plan: TIMED_PLAN } };
  return { run: timedRun, result: composeTimed(timedRun, timedSettings), again: composeTimed(timedRun, timedSettings) };
}
// 长片 [0,20) 等时横跨两带且两边折算后都最亮（0.448）；次亮 [2,8) 全程在第一带（0.303）；备用 [12,18) 全程在第二带且折算后更暗（0.099）
const baseFrames = () => [
  timedFrame('长片 · 横跨两带', 0, 20, gray(0.9)),
  timedFrame('次亮 · 一带内', 2, 6, gray(0.09)),
  timedFrame('备用 · 二带内', 12, 6, gray(0.03))
];
const at = (point, band) => point.contributions.find(c => c.band === band);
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
  timed() {
    const { run: timedRun, result, again } = timedSetup(baseFrames());
    const point = inspect(timedRun, result, TX, TY);
    const long = point.contributions.filter(c => c.frame.startsWith('长片'));
    return {
      status: result.status,
      contributions: point.contributions,
      checks: {
        长片只计入第二带: long.length === 1 && long[0].band === 1,
        第一带取自次亮: at(point, 0)?.frame.startsWith('次亮') && at(point, 0).overlap === 6,
        两带都有来源: point.contributions.length === 2,
        反复合成结果一致: JSON.stringify(summarize(timedRun, result)) === JSON.stringify(summarize(timedRun, again))
      }
    };
  },
  'timed-rescue'() {
    const frames = baseFrames();
    frames[1] = timedFrame('次亮 · 一带内', 2, 6, [255, 85, 85]); // 次亮片只在测试像素饱和
    const { run: timedRun, result } = timedSetup(frames);
    const point = inspect(timedRun, result, TX, TY);
    return {
      contributions: point.contributions,
      clipped: point.clipped,
      checks: {
        次亮仍保留但像素不可参选: result.verdict[1].included && point.clipped.includes('次亮 · 一带内'),
        两带仍填满: point.contributions.length === 2,
        第一带改取长片: at(point, 0)?.frame.startsWith('长片') && at(point, 0).overlap === 10,
        第二带改取备用: at(point, 1)?.frame.startsWith('备用') && at(point, 1).overlap === 6
      }
    };
  },
  'timed-edge'() {
    const frames = [...baseFrames(), timedFrame('亮片 · 关门即一带开门', -5, 5, gray(0.95))]; // [-5,0) 恰在色带一开始时关门
    const { run: timedRun, result } = timedSetup(frames);
    const point = inspect(timedRun, result, TX, TY);
    const report = summarize(timedRun, result);
    return {
      contributions: point.contributions,
      checks: {
        亮片不能给该带供材: !point.contributions.some(c => c.frame.startsWith('亮片')),
        亮片全程无来源: report.sources.find(s => s.id.startsWith('亮片'))?.pixels === 0,
        分配保持最优: at(point, 0)?.frame.startsWith('次亮') && at(point, 1)?.frame.startsWith('长片')
      }
    };
  },
  'timed-blank'() {
    const frames = [timedFrame('单帧 · 只在一带', 2, 6, gray(0.5))];
    const { run: timedRun, result } = timedSetup(frames);
    const point = inspect(timedRun, result, TX, TY);
    const report = summarize(timedRun, result);
    const blue = result.rgb[(TY * SIDE + TX) * 3 + 2];
    return {
      contributions: point.contributions,
      bandPixels: report.bands.map(b => b.pixels),
      checks: {
        第一带有来源: at(point, 0)?.frame.startsWith('单帧'),
        第二带保持空白: at(point, 1) === undefined && report.bands[1].pixels === 0 && blue === 0
      }
    };
  },
  'timed-report'() {
    const { run: timedRun, result } = timedSetup(baseFrames());
    const report = summarize(timedRun, result);
    const point = inspect(timedRun, result, TX, TY);
    const fromReport = report.contributions.filter(c => c.x === TX && c.y === TY);
    return {
      report,
      checks: {
        报告与点查一致: JSON.stringify(fromReport) === JSON.stringify(point.contributions.map(({ band, frame, overlap, brightness }) => ({ x: TX, y: TY, band, frame, overlap: Number(overlap.toFixed(9)), brightness: Number(brightness.toFixed(9)) })))
      }
    };
  }
};
