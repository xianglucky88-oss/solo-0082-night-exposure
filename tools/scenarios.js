import { sample } from '../stack/demo.js';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { provenance } from '../stack/provenance.js';
import { trailPixels } from '../stack/preview.js';
import { sampleDual, geometry } from '../stack/dual-demo-field.js';
import { buildDualTrack, render, inspectDual, statusCounts, STATUS } from '../stack/dual-track.js';
const input = sample(), run = createRun(input);
const settings = { threshold: .09, overrides: new Map() };
const defaultResult = () => compose(run, settings);
const dualSample = sampleDual();
const dual = buildDualTrack(dualSample);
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
  dualTrack() {
    return {
      scales: dual.scales,
      backgrounds: dual.backgrounds,
      counts: statusCounts(dual),
      intersection: inspectDual(dual, geometry.crossPixel[0], geometry.crossPixel[1]),
      saturated: inspectDual(dual, geometry.mainSaturated[0], geometry.mainSaturated[1]),
      emptyEdge: inspectDual(dual, geometry.missingRef1[0], geometry.missingRef1[1]),
      bothOnMaxError: render(dual).reduce((max, value, i) => Math.max(max, Math.abs(value - dualSample.main.rgb[i])), 0)
    };
  },
  dualTrackToggles() {
    const both = render(dual, { trail1: true, trail2: true });
    const only1 = render(dual, { trail1: true, trail2: false });
    const only2 = render(dual, { trail1: false, trail2: true });
    const off = render(dual, { trail1: false, trail2: false });
    return { both, only1, only2, off, inseparable: STATUS.INSEPARABLE };
  }
};
