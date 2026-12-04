import { sample } from '../stack/demo.js';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { provenance } from '../stack/provenance.js';
import { trailPixels } from '../stack/preview.js';
import { createFourExposureArcCase, deleteArcCandidate, naiveBrightestSequence } from '../stack/arc-scenario.js';
import { listOneSwitchHandoffs, planArcHandoff } from '../stack/arc-handoff.js';
import { arcPlanReport } from '../stack/arc-run.js';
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
  arc() {
    const arcCase = createFourExposureArcCase();
    const input = {
      width: arcCase.spec.width,
      height: arcCase.spec.height,
      path: arcCase.path,
      exposures: arcCase.exposures,
      hot: arcCase.run.hot,
      minLinearLuminance: arcCase.spec.minLinearLuminance
    };
    const selected = planArcHandoff(input);
    const increaseCase = deleteArcCandidate(
      arcCase,
      arcCase.spec.increaseDeletion.pathIndex,
      arcCase.spec.increaseDeletion.exposureIndex
    );
    const blockedCase = deleteArcCandidate(
      arcCase,
      arcCase.spec.blockedDeletion.pathIndex,
      arcCase.spec.blockedDeletion.exposureIndex
    );
    const increase = planArcHandoff({ ...input, exposures: increaseCase.exposures });
    const blocked = planArcHandoff({ ...input, exposures: blockedCase.exposures });
    return {
      dimensions: [arcCase.spec.width, arcCase.spec.height],
      pathLength: arcCase.path.length,
      naiveBrightest: naiveBrightestSequence(arcCase).map(item => item.exposureIndex),
      selected: arcPlanReport(selected),
      e0e2Candidates: listOneSwitchHandoffs(input)
        .filter(item => item.from === 0 && item.to === 2)
        .map(item => ({ at: item.at, x: item.x, y: item.y, cost: item.cost })),
      bridgeDeletionIncreasesChanges: arcPlanReport(increase),
      criticalBridgeDeletionBlocked: arcPlanReport(blocked)
    };
  }
};
