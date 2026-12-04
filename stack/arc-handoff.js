import { luminance } from './luminance.js';
import { encode } from './srgb.js';

/**
 * Arc hand-off planner.
 *
 * The arc is an ordered, non-repeating chain of raster pixels.  A complete
 * plan partitions that chain into runs whose exposure indices are strictly
 * increasing in import order.  Every change has a two-pixel runway: the first
 * pixel after the change is the blend/handoff pixel and the following pixel
 * must also belong to the new exposure.  At the handoff pixel both the old
 * and new exposures must still satisfy every pixel candidate condition.
 */

const RGB_CHANNELS = 3;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeArcPath(path, width, height, options = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('弧路径需要有效的画幅宽高');
  }
  if (!Array.isArray(path) && !(path instanceof Uint32Array) && !(path instanceof Int32Array)) {
    throw new Error('弧路径必须是按顺序排列的像素数组');
  }
  const connectivity = options.connectivity === 8 || options.connectivity === '8' ? 8 : 4;
  const points = [];
  const indices = [];
  const seen = new Set();

  for (let i = 0; i < path.length; i++) {
    const item = path[i];
    let x;
    let y;
    let p;
    if (typeof item === 'number' && Number.isInteger(item)) {
      p = item;
      if (p < 0 || p >= width * height) throw new Error(`弧像素 ${i} 的序号 ${p} 超出画幅`);
      x = p % width;
      y = Math.floor(p / width);
    } else if (Array.isArray(item) && item.length >= 2) {
      [x, y] = item.map(Number);
      if (![x, y].every(Number.isInteger) || x < 0 || y < 0 || x >= width || y >= height) {
        throw new Error(`弧像素 ${i} 的坐标越界`);
      }
      p = y * width + x;
    } else if (isPlainObject(item) && Number.isInteger(item.x) && Number.isInteger(item.y)) {
      ({ x, y } = item);
      if (x < 0 || y < 0 || x >= width || y >= height) throw new Error(`弧像素 ${i} 的坐标越界`);
      p = y * width + x;
    } else {
      throw new Error(`弧像素 ${i} 必须是像素序号或 {x,y}`);
    }
    if (seen.has(p)) throw new Error(`弧路径不得重复像素：(${x}, ${y})`);
    seen.add(p);
    points.push({ x, y, p });
    indices.push(p);
  }

  if (indices.length === 0) throw new Error('弧路径至少包含一个像素');
  for (let i = 1; i < points.length; i++) {
    const dx = Math.abs(points[i].x - points[i - 1].x);
    const dy = Math.abs(points[i].y - points[i - 1].y);
    const adjacent = connectivity === 4 ? dx + dy === 1 : Math.max(dx, dy) === 1;
    if (!adjacent) {
      throw new Error(`弧路径第 ${i - 1} 与 ${i} 个像素不相邻（连接方式 ${connectivity}）`);
    }
  }
  return { points, indices, connectivity };
}

export function linearRgbDifference(frameA, offsetA, frameB, offsetB) {
  const a = frameA.rgb;
  const b = frameB.rgb;
  const difference = [
    Math.abs(a[offsetA] - b[offsetB]),
    Math.abs(a[offsetA + 1] - b[offsetB + 1]),
    Math.abs(a[offsetA + 2] - b[offsetB + 2])
  ];
  return { difference, cost: difference[0] + difference[1] + difference[2] };
}

function exposureLuminance(frame, p) {
  const offset = p * RGB_CHANNELS;
  if (!frame?.rgb || frame.rgb.length < offset + RGB_CHANNELS) {
    throw new Error('曝光缺少与画幅匹配的线性 RGB 数据');
  }
  return luminance(frame.rgb, offset);
}

/**
 * Build the candidate matrix.  The default conditions are exactly the rules
 * used by the ordinary composer:
 *   - frame is retained by the quality/override decision;
 *   - the pixel is not a dark-field hot pixel;
 *   - the original (pre-normalization) pixel is not saturated;
 *   - the normalized linear Rec.709 luminance is at/above the floor.
 *
 * `customEligible(frame, pathItem, pathIndex)` may add task-specific rules.
 */
export function buildArcCandidates({
  path,
  width,
  height,
  exposures,
  hot,
  minLinearLuminance = 0,
  customEligible = null
}) {
  const arc = normalizeArcPath(path, width, height);
  if (!Array.isArray(exposures) || exposures.length === 0 || exposures.length > 32) {
    throw new Error('需要 1–32 张按导入顺序排列的曝光');
  }
  if (!Number.isFinite(minLinearLuminance) || minLinearLuminance < 0) {
    throw new Error('线性亮度下限必须是非负有限数');
  }
  const m = arc.indices.length;
  const n = exposures.length;
  const eligible = new Uint8Array(m * n);
  const reasons = Array.from({ length: m }, () => Array.from({ length: n }, () => []));

  for (let i = 0; i < m; i++) {
    const pathItem = arc.points[i];
    const p = pathItem.p;
    for (let j = 0; j < n; j++) {
      const frame = exposures[j];
      const why = reasons[i][j];
      let ok = true;
      if (frame.included === false) { ok = false; why.push('frame-excluded'); }
      if (hot && hot[p]) { ok = false; why.push('hot-pixel'); }
      if (frame.clip && frame.clip[p]) { ok = false; why.push('saturated'); }
      const light = exposureLuminance(frame, p);
      if (!Number.isFinite(light) || light < minLinearLuminance) {
        ok = false;
        why.push('linear-floor');
      }
      if (customEligible && !customEligible(frame, pathItem, i, j)) {
        ok = false;
        why.push('custom');
      }
      eligible[i * n + j] = ok ? 1 : 0;
    }
  }
  return { arc, eligible, reasons, minLinearLuminance };
}

function compareKeys(a, b) {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

function compareStates(a, b) {
  if (a.changes !== b.changes) return a.changes - b.changes;
  if (a.cost !== b.cost) return a.cost - b.cost;
  return compareKeys(a.key, b.key);
}

function betterCandidate(current, candidate) {
  if (!candidate) return false;
  return !current || compareStates(candidate, current) < 0;
}

function makeSwitch({ at, pathItem, from, to, exposures }) {
  const p = pathItem.p;
  const offset = p * RGB_CHANNELS;
  const measured = linearRgbDifference(exposures[from], offset, exposures[to], offset);
  return {
    at,
    pixel: p,
    x: pathItem.x,
    y: pathItem.y,
    from,
    to,
    fromOrdinal: exposures[from].order ?? from + 1,
    toOrdinal: exposures[to].order ?? to + 1,
    cost: measured.cost,
    rgbDifference: measured.difference,
    fromLinearRgb: Array.from(exposures[from].rgb.subarray(offset, offset + 3)),
    toLinearRgb: Array.from(exposures[to].rgb.subarray(offset, offset + 3)),
    mixedLinearRgb: [0, 1, 2].map(c =>
      (exposures[from].rgb[offset + c] + exposures[to].rgb[offset + c]) / 2)
  };
}

function materializePlan(state, arc, exposures) {
  const m = arc.indices.length;
  const assignments = new Int16Array(m).fill(-1);
  const handoffAt = new Int16Array(m).fill(-1);
  const switches = state.switches;
  let cursor = 0;
  let current = state.initial;
  for (const sw of switches) {
    for (let i = cursor; i < sw.at; i++) assignments[i] = current;
    assignments[sw.at] = sw.to;
    cursor = sw.at + 1;
    current = sw.to;
  }
  for (let i = cursor; i < m; i++) assignments[i] = current;
  const handoffs = new Map();
  switches.forEach((sw, switchIndex) => {
    handoffAt[sw.at] = switchIndex;
    handoffs.set(sw.at, sw);
  });

  const segments = [];
  let start = 0;
  let exposure = state.initial;
  for (const sw of switches) {
    segments.push({
      exposure,
      ordinal: exposures[exposure].order ?? exposure + 1,
      start,
      end: sw.at - 1,
      length: sw.at - start
    });
    start = sw.at;
    exposure = sw.to;
  }
  segments.push({
    exposure,
    ordinal: exposures[exposure].order ?? exposure + 1,
    start,
    end: m - 1,
    length: m - start
  });

  return {
    status: 'complete',
    changes: state.changes,
    cost: state.cost,
    tieKey: state.key.slice(),
    initialExposure: state.initial,
    assignments,
    handoffAt,
    handoffs,
    switches,
    segments
  };
}

/**
 * Solve the constrained arc hand-off.
 *
 * DP state at path position i:
 *   free[e]  - position i is assigned to e and a switch may start at i+1;
 *   locked[e]- position i is the first pixel of a newly switched run, so i+1
 *              must remain with e.
 *
 * A switch beginning at i is allowed only from free[e], to f > e, when i+1
 * exists and e, f are eligible at i while f is eligible at i+1.
 */
export function planArcHandoff(input) {
  const candidates = buildArcCandidates(input);
  const { arc, eligible } = candidates;
  const exposures = input.exposures;
  const m = arc.indices.length;
  const n = exposures.length;
  const ok = (i, j) => eligible[i * n + j] === 1;

  let free = Array.from({ length: n }, () => null);
  let locked = Array.from({ length: n }, () => null);
  for (let e = 0; e < n; e++) {
    if (!ok(0, e)) continue;
    free[e] = { changes: 0, cost: 0, key: [e], initial: e, switches: [] };
  }

  for (let i = 1; i < m; i++) {
    const nextFree = Array.from({ length: n }, () => null);
    const nextLocked = Array.from({ length: n }, () => null);
    const keepFree = (e, state) => {
      if (betterCandidate(nextFree[e], state)) nextFree[e] = state;
    };
    const keepLocked = (e, state) => {
      if (betterCandidate(nextLocked[e], state)) nextLocked[e] = state;
    };

    for (let e = 0; e < n; e++) {
      if (ok(i, e)) {
        if (free[e]) keepFree(e, free[e]);
        if (locked[e]) keepFree(e, locked[e]);
      }
    }

    if (i + 1 < m) {
      for (let oldE = 0; oldE < n; oldE++) {
        const previous = free[oldE];
        if (!previous || !ok(i, oldE)) continue;
        for (let newE = oldE + 1; newE < n; newE++) {
          if (!ok(i, newE) || !ok(i + 1, newE)) continue;
          const handoff = makeSwitch({
            at: i,
            pathItem: arc.points[i],
            from: oldE,
            to: newE,
            exposures
          });
          const state = {
            changes: previous.changes + 1,
            cost: previous.cost + handoff.cost,
            key: [...previous.key, i, newE],
            initial: previous.initial,
            switches: [...previous.switches, handoff]
          };
          keepLocked(newE, state);
        }
      }
    }

    free = nextFree;
    locked = nextLocked;
  }

  let best = null;
  for (let e = 0; e < n; e++) {
    if (betterCandidate(best, free[e])) best = free[e];
  }

  if (!best) {
    const emptyPixels = [];
    for (let i = 0; i < m; i++) {
      const count = Array.from({ length: n }, (_, j) => eligible[i * n + j]).reduce((a, b) => a + b, 0);
      if (count === 0) emptyPixels.push(i);
    }
    return {
      status: 'blocked',
      arc,
      candidates,
      changes: null,
      cost: null,
      message: `这条 ${m} 像素星弧无法完成严格递增交接；不能分段绘制`,
      emptyCandidatePathIndexes: emptyPixels
    };
  }

  const plan = materializePlan(best, arc, exposures);
  return { ...plan, arc, candidates, message: `弧交接完成：${plan.changes} 次更换，线性 RGB 差合计 ${plan.cost.toFixed(6)}` };
}

/** Enumerate every feasible plan containing exactly one exposure change. */
export function listOneSwitchHandoffs(input) {
  const candidates = buildArcCandidates(input);
  const { arc, eligible } = candidates;
  const exposures = input.exposures;
  const m = arc.indices.length;
  const n = exposures.length;
  const ok = (i, j) => eligible[i * n + j] === 1;
  const results = [];

  for (let from = 0; from < n; from++) {
    for (let to = from + 1; to < n; to++) {
      for (let at = 1; at + 1 < m; at++) {
        let valid = true;
        for (let i = 0; i < at; i++) {
          if (!ok(i, from)) { valid = false; break; }
        }
        if (!valid || !ok(at, from) || !ok(at, to) || !ok(at + 1, to)) continue;
        for (let i = at; i < m; i++) {
          if (!ok(i, to)) { valid = false; break; }
        }
        if (!valid) continue;
        const handoff = makeSwitch({ at, pathItem: arc.points[at], from, to, exposures });
        results.push({
          changes: 1,
          initialExposure: from,
          at,
          pixel: arc.indices[at],
          x: arc.points[at].x,
          y: arc.points[at].y,
          from,
          to,
          cost: handoff.cost,
          rgbDifference: handoff.rgbDifference
        });
      }
    }
  }
  return results.sort((a, b) => a.at - b.at || a.from - b.from || a.to - b.to);
}

/** Validate a materialized plan independently of the DP result. */
export function validateArcPlan(plan, input) {
  const candidates = buildArcCandidates(input);
  const { arc, eligible } = candidates;
  const m = arc.indices.length;
  const n = input.exposures.length;
  const errors = [];
  if (plan.status !== 'complete') return ['plan is not complete'];
  if (!(plan.assignments instanceof Int16Array) || plan.assignments.length !== m) errors.push('assignment length mismatch');
  const ok = (i, j) => Number.isInteger(j) && j >= 0 && j < n && eligible[i * n + j] === 1;

  for (let i = 0; i < m; i++) {
    const e = plan.assignments[i];
    if (!ok(i, e)) errors.push(`position ${i} assigned to ineligible exposure ${e}`);
  }

  let expectedChanges = 0;
  for (const sw of plan.switches) {
    expectedChanges++;
    const i = sw.at;
    if (i < 1 || i + 1 >= m) errors.push(`switch at ${i} lacks a following runway pixel`);
    if (plan.assignments[i - 1] !== sw.from) errors.push(`switch ${i} old assignment mismatch`);
    if (plan.assignments[i] !== sw.to || plan.assignments[i + 1] !== sw.to) {
      errors.push(`switch ${i} does not reserve ${i},${i + 1} for new exposure`);
    }
    if (!(sw.to > sw.from)) errors.push(`switch ${i} exposure order is not strictly increasing`);
    if (!ok(i, sw.from)) errors.push(`old exposure ${sw.from} is not eligible at handoff ${i}`);
    if (!ok(i, sw.to)) errors.push(`new exposure ${sw.to} is not eligible at handoff ${i}`);
    if (!ok(i + 1, sw.to)) errors.push(`new exposure ${sw.to} is not eligible at runway ${i + 1}`);
  }

  let actualChanges = 0;
  for (let i = 1; i < m; i++) {
    if (plan.assignments[i] !== plan.assignments[i - 1]) {
      actualChanges++;
      const sw = plan.switches.find(item => item.at === i);
      if (!sw || sw.from !== plan.assignments[i - 1] || sw.to !== plan.assignments[i]) {
        errors.push(`assignment change at ${i} is not a recorded valid switch`);
      }
    }
  }
  if (actualChanges !== plan.changes || expectedChanges !== plan.changes) {
    errors.push('switch count mismatch');
  }
  return errors;
}

/**
 * Apply a complete plan to an existing ordinary composite.  Every pixel outside
 * the arc is copied unchanged.  At a handoff first pixel the two linear RGB
 * values are averaged 50/50; all other arc pixels use the selected exposure.
 */
export function applyArcPlan(base, plan, runOrFrames, options = {}) {
  if (!plan || plan.status !== 'complete') throw new Error('没有完整弧交接方案；必须保留旧图');
  const frames = runOrFrames?.corrected ?? runOrFrames?.exposures ?? runOrFrames;
  if (!Array.isArray(frames)) throw new Error('缺少曝光线性 RGB 数据');
  const width = options.width ?? runOrFrames?.width;
  const height = options.height ?? runOrFrames?.height;
  if (!Number.isInteger(width) || !Number.isInteger(height)) throw new Error('缺少成片画幅');
  const path = plan.arc?.indices ?? plan.path?.indices;
  if (!Array.isArray(path) && !(path instanceof Array)) throw new Error('方案缺少弧路径');

  const rgb = new Float32Array(base.rgb);
  const source = base.source ? new Int16Array(base.source) : new Int16Array(width * height).fill(-1);
  const inspections = new Map();

  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    const offset = p * 3;
    const switchIndex = plan.handoffAt?.[i] ?? -1;
    if (switchIndex >= 0 && plan.switches[switchIndex]) {
      const sw = plan.switches[switchIndex];
      for (let c = 0; c < 3; c++) {
        rgb[offset + c] = (frames[sw.from].rgb[offset + c] + frames[sw.to].rgb[offset + c]) * 0.5;
      }
      source[p] = sw.to;
      inspections.set(p, {
        onArc: true,
        pathIndex: i,
        role: 'handoff',
        x: p % width,
        y: Math.floor(p / width),
        sources: [
          { exposureIndex: sw.from, id: frames[sw.from].id ?? `曝光 ${sw.from + 1}`, weight: 0.5, linearRgb: sw.fromLinearRgb },
          { exposureIndex: sw.to, id: frames[sw.to].id ?? `曝光 ${sw.to + 1}`, weight: 0.5, linearRgb: sw.toLinearRgb }
        ],
        outputLinearRgb: sw.mixedLinearRgb.slice()
      });
    } else {
      const e = plan.assignments[i];
      const frame = frames[e];
      for (let c = 0; c < 3; c++) rgb[offset + c] = frame.rgb[offset + c];
      source[p] = e;
      inspections.set(p, {
        onArc: true,
        pathIndex: i,
        role: 'segment',
        x: p % width,
        y: Math.floor(p / width),
        sources: [{
          exposureIndex: e,
          id: frame.id ?? `曝光 ${e + 1}`,
          weight: 1,
          linearRgb: Array.from(frame.rgb.subarray(offset, offset + 3))
        }],
        outputLinearRgb: Array.from(rgb.subarray(offset, offset + 3))
      });
    }
  }

  return {
    ...base,
    rgb,
    source,
    arcPlan: plan,
    arcInspections: inspections,
    arcStatus: 'complete'
  };
}

export function inspectArcPoint(result, run, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= run.width || y >= run.height) {
    throw new Error('点查坐标超出画幅');
  }
  const p = y * run.width + x;
  const arcPoint = result.arcInspections?.get?.(p);
  if (arcPoint) {
    return {
      ...arcPoint,
      pixel: p,
      sources: arcPoint.sources.map(source => ({
        ...source,
        srgbRgb: source.linearRgb.map(value => encode(value))
      }))
    };
  }
  const winnerIndex = result.source?.[p] ?? -1;
  const frame = winnerIndex >= 0 ? run.corrected[winnerIndex] : null;
  return {
    onArc: false,
    pixel: p,
    x,
    y,
    role: 'outside-arc',
    source: frame?.id ?? null,
    exposureIndex: winnerIndex >= 0 ? winnerIndex : null,
    linearRgb: frame ? Array.from(frame.rgb.subarray(p * 3, p * 3 + 3)) : null
  };
}
