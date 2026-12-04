import { sample, sloped, slopes } from '../stack/demo.js';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { provenance } from '../stack/provenance.js';
import { trailPixels } from '../stack/preview.js';
import { levelingReport } from '../stack/audit.js';
import { median } from '../stack/median.js';
const input = sample(), run = createRun(input);
const settings = { threshold: .09, overrides: new Map() };
const defaultResult = () => compose(run, settings);
const slopedInput = sloped(), slopedRun = createRun(slopedInput), slopedSettings = { threshold: .09, overrides: new Map() };
const slopedResult = () => compose(slopedRun, slopedSettings);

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
  leveling() { return levelingEvidence(slopedRun, slopedResult()); },
  baseline() {
    const result = slopedResult();
    const bases = slopedRun.corrected.filter(frame => frame.leveling.passed).map(frame => frame.leveling.base);
    return { flatBackground: [0, 1, 2].map(c => median(bases.map(base => base[c]))), perFrame: slopedRun.corrected.map(frame => ({ id: frame.id, base: frame.leveling?.base ?? null, windows: frame.leveling?.windows?.filter(window => window.kind === 'reference').map(window => ({ id: window.id, predicted: window.predicted })) ?? null })), status: result.status };
  },
  recheck() {
    const report = levelingEvidence(slopedRun, slopedResult());
    const frame = slopedRun.corrected.find(f => !f.leveling.passed && f.leveling.reason?.startsWith('复测窗超差'));
    const override = compose(slopedRun, { ...slopedSettings, overrides: new Map([[frame.id, true]]) });
    return { frame: frame.id, reason: frame.leveling.reason, includedAfterOverride: override.verdict.find(row => row.id === frame.id).included, blocked: override.verdict.find(row => row.id === frame.id).blocked, report: report.frames.find(row => row.id === frame.id) };
  },
  slopes() {
    const pair = slopes(), pairRun = createRun(pair), result = compose(pairRun, slopedSettings);
    return { quality: pairRun.quality.map(row => row.sky), verdict: result.verdict.map(row => ({ id: row.id, sky: row.sky, issue: row.issue, included: row.included })), base: pairRun.corrected.map(f => f.leveling.base), sources: [...new Set(result.source)].filter(index => index >= 0).map(index => pairRun.corrected[index].id), excessAtStar: starExcess(pairRun, result) };
  },
  slopesRecheck() {
    const pair = slopes(true), pairRun = createRun(pair);
    const result = compose(pairRun, slopedSettings);
    const forced = compose(pairRun, { ...slopedSettings, overrides: new Map([[pairRun.corrected[1].id, true]]) });
    return { reason: pairRun.corrected[1].leveling.reason, verdict: forced.verdict.map(row => ({ id: row.id, issue: row.issue, blocked: row.blocked, included: row.included })), usedAfterOverride: [...new Set(forced.source)].filter(index => index >= 0).map(index => pairRun.corrected[index].id), autoUsed: [...new Set(result.source)].filter(index => index >= 0).map(index => pairRun.corrected[index].id) };
  },
  levelingOff() {
    const off = createRun({ ...slopedInput, leveling: { enabled: false } });
    const result = compose(off, slopedSettings);
    return { status: result.status, leveling: result.leveling, verdict: result.verdict.map(row => ({ id: row.id, issue: row.issue, included: row.included })), firstPixel: [...off.corrected[0].rgb.slice(0, 3)] };
  }
};

function starExcess(run, result) {
  let brightest = 0, best = -1;
  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    const light = run.corrected[0].above ? run.corrected[0].above[p * 3] : run.corrected[0].rgb[p * 3];
    if (light > best) { best = light; brightest = p; }
  }
  return { pixel: [brightest % run.width, Math.floor(brightest / run.width)], winner: result.source[brightest] >= 0 ? run.corrected[result.source[brightest]].id : null, excess: run.corrected.map(frame => frame.above?.[brightest * 3] ?? null) };
}

function levelingEvidence(run, result) {
  const audit = levelingReport(run, result);
  return { quality: audit.quality, frames: audit.frames.map(frame => ({ id: frame.id, passed: frame.passed, reason: frame.reason, included: frame.included, tried: frame.tried, qualified: frame.qualified, base: frame.base, windows: frame.windows?.map(window => ({ id: window.id, kind: window.kind, ok: window.ok, predicted: window.predicted, median: window.median, difference: window.difference, tolerance: window.tolerance })) })) };
}
