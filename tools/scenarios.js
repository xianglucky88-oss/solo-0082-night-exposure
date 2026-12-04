import { sample } from '../stack/demo.js';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { provenance } from '../stack/provenance.js';
import { trailPixels } from '../stack/preview.js';
import { calibrationSample } from './calibration-demo.js';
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
  transmission() {
    const built = calibrationSample();
    const result = compose(built.run, { threshold: 1, overrides: new Map(), calibration: built.config });
    const point = inspect(built.run, result, built.probe.x, built.probe.y);
    // 用点查返回的同一份估计，按典型透过率重新排名，验证与保守选源不同。
    const typicalRanking = point.candidates
      .filter(c => c.eligible)
      .map(c => ({ id: c.id, typicalScore: c.conservative * c.upper / c.typical }))
      .sort((a, b) => b.typicalScore - a.typicalScore);
    return {
      status: result.status,
      missing: result.missing,
      conservativeChosen: point.source,
      typicalWouldChoose: typicalRanking[0]?.id,
      chosenTransmission: point.transmission,
      invalidNodesPerFrame: result.calibration.frames.map(frameGrid =>
        frameGrid.nodes.filter(node => !node.valid).length)
    };
  }
};
