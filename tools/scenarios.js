import { sample } from '../stack/demo.js';
import { jitterSample } from '../stack/demo-jitter.js';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspect } from '../stack/inspect.js';
import { inspectJitter } from '../stack/jitter/inspect-jitter.js';
import { summarize } from '../stack/report.js';
import { provenance } from '../stack/provenance.js';
import { trailPixels } from '../stack/preview.js';
const input = sample(), run = createRun(input);
const settings = { threshold: .09, overrides: new Map() };
const defaultResult = () => compose(run, settings);
const jitterRun = createRun(jitterSample());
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
  jitter() {
    const result = compose(jitterRun, { threshold: 0.05, overrides: new Map() });
    return {
      regions: inspectJitter(jitterRun, '亮片'),
      badWindow: inspectJitter(jitterRun, '亮片', '坏区', '坏区-w1'),
      badPixelSource: result.source[10 * jitterRun.width + 8],
      goodPixelSource: result.source[34 * jitterRun.width + 8],
      report: summarize(jitterRun, result).jitter,
    };
  },
};
