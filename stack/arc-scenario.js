import { createRun } from './run.js';
import { selection } from './selection.js';
import { compose } from './compose.js';
import { encode } from './srgb.js';

/**
 * Deterministic four-exposure overlap case used by `npm run arc:check`.
 *
 * The chain is a horizontal 12-pixel arc on a 16x8 frame.  The four ordered
 * exposures have overlapping coverage.  Their linear profiles are deliberately
 * zig-zagged so ordinary per-pixel brightest selection oscillates; the strict
 * arc planner instead finds one E0 -> E2 hand-off at path index 5.
 */
export const ARC_VERIFICATION_SPEC = Object.freeze({
  width: 16,
  height: 8,
  pathStartX: 2,
  pathY: 4,
  length: 12,
  minLinearLuminance: 0.12,
  threshold: 0.09,
  referenceSeconds: 1,
  exposureSeconds: 1,
  // Rows are exposures in import order; columns are positions along the arc.
  targetLinearRgb: Object.freeze([
    Object.freeze([0.90, 0.88, 0.91, 0.84, 0.88, 0.70, 0.55, 0.30, 0.20, 0.10, 0.05, 0.02]),
    Object.freeze([0.08, 0.92, 0.86, 0.93, 0.82, 0.90, 0.80, 0.86, 0.78, 0.70, 0.65, 0.08]),
    Object.freeze([0.05, 0.08, 0.10, 0.11, 0.35, 0.65, 0.88, 0.80, 0.90, 0.84, 0.88, 0.88]),
    Object.freeze([0.02, 0.03, 0.05, 0.08, 0.10, 0.15, 0.30, 0.55, 0.70, 0.92, 0.82, 0.94])
  ]),
  // Removing E0's qualification at path index 4 removes the t=4 candidate and
  // invalidates the baseline prefix through t=5; the optimum becomes 2 changes.
  increaseDeletion: Object.freeze({ pathIndex: 4, exposureIndex: 0, name: '桥接位 i=4 的 E0 合格条件' }),
  // Removing E0 at path index 1 leaves E0 only able to own p0 and makes every
  // possible first switch violate the old-exposure bridge/run rule.
  blockedDeletion: Object.freeze({ pathIndex: 1, exposureIndex: 0, name: '桥接位 i=1 的 E0 合格条件' })
});

export function arcPathIndices(spec = ARC_VERIFICATION_SPEC) {
  return Array.from({ length: spec.length }, (_, i) => spec.pathY * spec.width + spec.pathStartX + i);
}

function makeFrameRgba(profile, spec) {
  const rgba = new Uint8ClampedArray(spec.width * spec.height * 4);
  for (let y = 0; y < spec.height; y++) {
    for (let x = 0; x < spec.width; x++) {
      const o = (y * spec.width + x) * 4;
      // Dark blue-grey background, well below the arc floor.
      rgba[o] = 12;
      rgba[o + 1] = 16;
      rgba[o + 2] = 24;
      rgba[o + 3] = 255;
    }
  }
  const path = arcPathIndices(spec);
  profile.forEach((linear, i) => {
    const o = path[i] * 4;
    const byte = encode(linear);
    rgba[o] = byte;
    rgba[o + 1] = byte;
    rgba[o + 2] = byte;
    rgba[o + 3] = 255;
  });
  return rgba;
}

export function createFourExposureArcCase(overrides = {}) {
  const spec = { ...ARC_VERIFICATION_SPEC, ...overrides };
  if (spec.length !== spec.targetLinearRgb[0].length) throw new Error('弧长与四曝光剖面长度不一致');
  const path = arcPathIndices(spec);
  const input = {
    width: spec.width,
    height: spec.height,
    reference: spec.referenceSeconds,
    dark: [],
    frames: spec.targetLinearRgb.map((profile, j) => ({
      id: `四曝 ${String(j + 1).padStart(2, '0')}`,
      exposure: spec.exposureSeconds,
      rgba: makeFrameRgba(profile, spec)
    }))
  };
  const run = createRun(input);
  const settings = { threshold: spec.threshold, overrides: new Map() };
  const verdict = selection(run, settings);
  const exposures = run.corrected.map((frame, index) => ({
    ...frame,
    included: verdict[index].included
  }));
  const base = compose(run, settings);
  return { spec, input, run, settings, verdict, exposures, path, base };
}

/**
 * Remove one qualified candidate by applying an existing per-pixel exclusion:
 * the selected original exposure is marked saturated at that arc pixel.  The
 * linear samples are retained so point inspection can still show the source.
 */
export function deleteArcCandidate(caseData, pathIndex, exposureIndex) {
  const p = caseData.path[pathIndex];
  const exposures = caseData.exposures.map((frame, j) => {
    if (j !== exposureIndex) return frame;
    const clip = new Uint8Array(frame.clip);
    clip[p] = 1;
    return { ...frame, clip };
  });
  return { ...caseData, exposures };
}

export function naiveBrightestSequence(caseData) {
  const { exposures, path } = caseData;
  return path.map((p, i) => {
    let best = 0;
    let bestLight = -Infinity;
    exposures.forEach((frame, j) => {
      if (frame.clip[p]) return;
      const light = 0.2126 * frame.rgb[p * 3]
        + 0.7152 * frame.rgb[p * 3 + 1]
        + 0.0722 * frame.rgb[p * 3 + 2];
      if (light > bestLight) {
        bestLight = light;
        best = j;
      }
    });
    return { pathIndex: i, pixel: p, exposureIndex: best, exposureId: exposures[best].id };
  });
}
