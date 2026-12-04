import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyArcPlan,
  buildArcCandidates,
  inspectArcPoint,
  normalizeArcPath,
  planArcHandoff
} from '../stack/arc-handoff.js';
import { createFourExposureArcCase } from '../stack/arc-scenario.js';

function compareKey(a, b) {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

function comparePlan(a, b) {
  if (a.changes !== b.changes) return a.changes - b.changes;
  if (a.cost !== b.cost) return a.cost - b.cost;
  return compareKey(a.key, b.key);
}

// Exhaustively enumerate every nondecreasing assignment and apply the same
// bridge/runway rules.  Used to cross-check the DP on small random cases.
function bruteForceBest(input) {
  const candidates = buildArcCandidates(input);
  const { arc, eligible } = candidates;
  const m = arc.indices.length;
  const n = input.exposures.length;
  const ok = (i, j) => eligible[i * n + j] === 1;
  let best = null;

  for (let code = 0; code < n ** m; code++) {
    const assignment = [];
    let rest = code;
    for (let i = 0; i < m; i++) {
      assignment.push(rest % n);
      rest = Math.floor(rest / n);
    }
    if (assignment.some((e, i) => !ok(i, e))) continue;

    const boundaries = [];
    for (let i = 1; i < m; i++) {
      if (assignment[i] !== assignment[i - 1]) boundaries.push(i);
    }
    if (boundaries.some(t => assignment[t] <= assignment[t - 1])) continue;

    const runs = [];
    let start = 0;
    for (let i = 1; i <= m; i++) {
      if (i === m || assignment[i] !== assignment[start]) {
        runs.push({ start, end: i - 1, exposure: assignment[start] });
        start = i;
      }
    }
    if (runs.slice(1).some(run => run.end - run.start + 1 < 2)) continue;

    let cost = 0;
    const key = [assignment[0]];
    let valid = true;
    for (const t of boundaries) {
      const from = assignment[t - 1];
      const to = assignment[t];
      if (!ok(t, from)) { valid = false; break; }
      const offset = arc.indices[t] * 3;
      const a = input.exposures[from].rgb;
      const b = input.exposures[to].rgb;
      cost += Math.abs(a[offset] - b[offset])
        + Math.abs(a[offset + 1] - b[offset + 1])
        + Math.abs(a[offset + 2] - b[offset + 2]);
      key.push(t, to);
    }
    if (!valid) continue;

    const candidate = { changes: boundaries.length, cost, key };
    if (!best || comparePlan(candidate, best) < 0) best = candidate;
  }
  return best;
}

function mulberry32(seed) {
  return function random() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('normalizes indices, coordinates, uniqueness and adjacency', () => {
  const arc = normalizeArcPath([62, 63, 55, 54], 8, 8);
  assert.deepEqual(arc.indices, [62, 63, 55, 54]);
  assert.deepEqual(arc.points.map(p => [p.x, p.y]), [[6, 7], [7, 7], [7, 6], [6, 6]]);
  assert.throws(() => normalizeArcPath([0, 2], 8, 8), /不相邻/);
  assert.throws(() => normalizeArcPath([0, 0], 8, 8), /不得重复/);
  assert.throws(() => normalizeArcPath([64], 8, 8), /超出画幅/);
});

test('tie-breaking chooses the earlier equal-cost switch position', () => {
  const width = 4;
  const height = 1;
  const path = [0, 1, 2, 3];
  const profiles = [
    [0.9, 0.25, 0.5, 0],
    [0, 0.75, 1, 0.8]
  ];
  const exposures = profiles.map((row, j) => {
    const rgb = new Float32Array(width * height * 3);
    row.forEach((value, p) => { rgb[p * 3] = rgb[p * 3 + 1] = rgb[p * 3 + 2] = value; });
    return { id: `E${j}`, order: j, rgb, clip: new Uint8Array(width * height), included: true };
  });
  const input = { width, height, path, exposures, minLinearLuminance: 0.1 };
  const plan = planArcHandoff(input);
  assert.equal(plan.status, 'complete');
  assert.equal(plan.changes, 1);
  assert.deepEqual(plan.tieKey, [0, 1, 1]);
  assert.equal(plan.switches[0].at, 1);
});

test('DP matches exhaustive enumeration on random small cases', () => {
  const random = mulberry32(20261204);
  for (let trial = 0; trial < 250; trial++) {
    const width = 8;
    const height = 2;
    const m = 2 + Math.floor(random() * 5);
    const path = Array.from({ length: m }, (_, i) => i);
    const n = 1 + Math.floor(random() * 4);
    const minLinearLuminance = random() * 0.25;
    const hot = new Uint8Array(width * height);
    const exposures = Array.from({ length: n }, (_, j) => {
      const rgb = new Float32Array(width * height * 3);
      const clip = new Uint8Array(width * height);
      for (let p = 0; p < width * height; p++) {
        const value = random();
        rgb[p * 3] = rgb[p * 3 + 1] = rgb[p * 3 + 2] = value;
        if (random() < 0.08) clip[p] = 1;
        if (random() < 0.04) hot[p] = 1;
      }
      return { id: `E${j}`, order: j, rgb, clip, included: random() < 0.92 };
    });
    const input = { width, height, path, exposures, hot, minLinearLuminance };
    const plan = planArcHandoff(input);
    const expected = bruteForceBest(input);
    if (!expected) {
      assert.equal(plan.status, 'blocked', `trial ${trial}: expected blocked`);
      continue;
    }
    assert.equal(plan.status, 'complete', `trial ${trial}: ${plan.message}`);
    assert.equal(plan.changes, expected.changes, `trial ${trial}: changes`);
    assert.deepEqual(plan.tieKey, expected.key, `trial ${trial}: tie key`);
    assert.ok(Math.abs(plan.cost - expected.cost) < 1e-10, `trial ${trial}: cost`);
  }
});

test('four-exposure verification fixture produces the required unique plan and mixed point', () => {
  const caseData = createFourExposureArcCase();
  const input = {
    width: caseData.spec.width,
    height: caseData.spec.height,
    path: caseData.path,
    exposures: caseData.exposures,
    hot: caseData.run.hot,
    minLinearLuminance: caseData.spec.minLinearLuminance
  };
  const plan = planArcHandoff(input);
  assert.equal(plan.status, 'complete', plan.message);
  assert.deepEqual(plan.tieKey, [0, 5, 2]);
  const result = applyArcPlan(caseData.base, plan, caseData.run);
  const point = inspectArcPoint(result, caseData.run, 7, 4);
  assert.equal(point.role, 'handoff');
  assert.deepEqual(point.sources.map(source => source.exposureIndex), [0, 2]);
  assert.ok(point.sources.every(source => source.weight === 0.5));
  assert.equal(result.rgb[0], caseData.base.rgb[0]);
  assert.throws(() => applyArcPlan(caseData.base, { status: 'blocked' }, caseData.run), /没有完整弧交接方案/);
});
