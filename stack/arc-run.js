import { selection } from './selection.js';
import { compose } from './compose.js';
import { planArcHandoff, applyArcPlan } from './arc-handoff.js';

export function planRunArc(run, settings, path, options = {}) {
  const verdict = selection(run, settings);
  const exposures = run.corrected.map((frame, index) => ({
    ...frame,
    included: verdict[index].included
  }));
  return planArcHandoff({
    width: run.width,
    height: run.height,
    path,
    exposures,
    hot: run.hot,
    ...options
  });
}

/**
 * Build the ordinary composite first (the unchanged old image).  If the arc
 * planner finds a complete plan, return a new composite whose arc pixels use
 * the hand-off rule and whose outside pixels are byte-for-byte the old one.
 * If planning is blocked, `result` is deliberately the old composite and the
 * caller must report that the arc cannot be handed over.
 */
export function createArcHandoff(run, settings, path, options = {}) {
  const base = compose(run, settings);
  if (base.status !== 'ready') {
    return { status: 'blocked', base, plan: null, result: base, message: '当前没有保留曝光，无法交接弧' };
  }
  const plan = planRunArc(run, settings, path, options);
  if (plan.status === 'blocked') {
    return { status: 'blocked', base, plan, result: base, message: plan.message };
  }
  const result = applyArcPlan(base, plan, run);
  return { status: 'complete', base, plan, result };
}

export function arcPlanReport(plan) {
  if (!plan) return null;
  if (plan.status === 'blocked') {
    return { status: 'blocked', message: plan.message, emptyCandidatePathIndexes: plan.emptyCandidatePathIndexes };
  }
  return {
    status: 'complete',
    changes: plan.changes,
    cost: plan.cost,
    tieKey: plan.tieKey,
    assignments: Array.from(plan.assignments),
    switches: plan.switches.map(sw => ({
      at: sw.at,
      x: sw.x,
      y: sw.y,
      from: sw.from,
      to: sw.to,
      cost: sw.cost,
      rgbDifference: sw.rgbDifference,
      fromLinearRgb: sw.fromLinearRgb,
      toLinearRgb: sw.toLinearRgb,
      mixedLinearRgb: sw.mixedLinearRgb
    }))
  };
}
