import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspectJitter } from '../stack/jitter/inspect-jitter.js';
import { buildJitter } from '../stack/jitter/regions.js';
import { skyLevel } from '../stack/sky.js';
import { summarize } from '../stack/report.js';
import { makeFrame, flat, paintLine, paintSideSpread, combine } from './helpers.js';

const W = 48, H = 40, REF = 6;
const SPLIT = 20; // 上半为坏区带，下半为好区带，像素数相等。

// 两个互不重叠的抖动区域，每区两个互不重叠窗口。
const region = (id, x, y) => ({
  id, x, y, width: 22, height: 16,
  windows: [
    { id: `${id}-w1`, x: x + 1, y: y + 2, width: 9, height: 11, dx: 1, dy: 0, length: 6, background: 0.02, minBright: 1 },
    { id: `${id}-w2`, x: x + 12, y: y + 2, width: 9, height: 11, dx: 1, dy: 0, length: 6, background: 0.02, minBright: 1 },
  ],
});
const jitterConfig = ['亮片', '中片', '暗片'].map(frame => ({
  frame, regions: [region('坏区', 2, 2), region('好区', 2, 22)],
}));

// 窗口几何中心列：x0+1+4.5 = x0+5.5；拖线锚点取整数像素 x0+5，长 6（半长 3）。
const trail = (x0, y) => paintLine(x0 + 5, y + 7, 6, 0.5);
const fourTrails = () => combine(trail(2, 2), trail(12, 2), trail(2, 22), trail(12, 22));
const goodTrails = () => combine(trail(2, 22), trail(12, 22));
// 坏区两个窗口的侧散。
const badSide = () => combine(
  paintSideSpread(2 + 5, 2 + 7, 6, 0.5),
  paintSideSpread(12 + 5, 2 + 7, 6, 0.5),
);

// 分区背景：上半（坏区所在）topLevel，下半（好区所在）baseLevel。
function background(topLevel, baseLevel) {
  return (x, y) => (y < SPLIT ? topLevel : baseLevel);
}

function light(id, topLevel, baseLevel, pattern) {
  return { id, exposure: REF, rgba: makeFrame(W, H, combine(background(topLevel, baseLevel), pattern)) };
}

function buildRun({ sideFrames = ['亮片', '中片', '暗片'], topLevel = 0.3, baseLevel = 0.08, midTop = 0.12, darkTop = 0.02, darkBase = null } = {}) {
  const lowBase = darkBase ?? baseLevel;
  const levels = { 亮片: [topLevel, baseLevel], 中片: [midTop, lowBase], 暗片: [darkTop ?? 0.02, lowBase] };
  const frames = ['亮片', '中片', '暗片'].map(id => {
    const [top, base] = levels[id];
    const pattern = sideFrames.includes(id) ? combine(badSide(), goodTrails()) : fourTrails();
    return light(id, top, base, pattern);
  });
  return createRun({ width: W, height: H, reference: REF, frames, dark: [], jitter: jitterConfig });
}

test('坏区在异常原片上被诊断出异常窗口并退选，正常原片的同区域保留', () => {
  const run = buildRun({ sideFrames: ['亮片', '中片'] });
  for (const id of ['亮片', '中片']) {
    const bad = inspectJitter(run, id, '坏区');
    assert.equal(bad.excluded, true);
    assert.ok(bad.reason.includes('异常窗口'));
  }
  // 暗片坏区无抖动异常，保持可用，作为坏区的接替帧。
  const darkBad = inspectJitter(run, '暗片', '坏区');
  assert.equal(darkBad.excluded, false);
  // 各帧好区始终正常。
  for (const id of ['亮片', '中片', '暗片']) {
    assert.equal(inspectJitter(run, id, '好区').excluded, false);
  }
});

test('坏区足以抬高旧天空取样：全帧取样越过门槛，排除坏区后好区天空降到门槛内', () => {
  const run = buildRun({ sideFrames: ['亮片'], topLevel: 0.3, baseLevel: 0.08 });
  const bright = run.corrected[0];
  const fullSky = skyLevel(bright.rgb, new Uint8Array(W * H)); // 旧规则：全帧取样
  const maskedSky = run.quality[0].sky; // 新规则：坏区退选后只取好区
  assert.ok(maskedSky < fullSky);
  // 阈值取两者之间：旧规则会判 bright-sky，新规则放行。
  const threshold = (fullSky + maskedSky) / 2;
  const verdict = compose(run, { threshold, overrides: new Map() }).verdict;
  assert.equal(verdict[0].issue, null);
});

test('排除坏区后好区由亮片胜出，坏区由较暗的接替帧顶替', () => {
  const run = buildRun({ sideFrames: ['亮片'], topLevel: 0.16, baseLevel: 0.08 });
  const result = compose(run, { threshold: 0.5, overrides: new Map() });
  assert.equal(result.status, 'ready');
  assert.equal(result.source[30 * W + 6], 0); // 好区：亮片(order 0)最亮且可用
  assert.equal(result.source[8 * W + 6], 1);  // 坏区：亮片退选，中片(order 1)接替
});

test('整帧过曝比例规则照旧：抖动退选不改变 clipped，且不产生误判', () => {
  const run = buildRun({ sideFrames: ['亮片'] });
  assert.deepEqual(run.quality.map(q => q.clipped), [0, 0, 0]);
  const verdict = compose(run, { threshold: 0.9, overrides: new Map() }).verdict;
  assert.ok(verdict.every(v => v.issue !== 'clipped'));
});

test('强制保留可绕过天空门槛，但不能让退选的坏区重新参与最亮选片', () => {
  // 亮片好区 0.07 高于门槛 0.05（自动出局），中片、暗片好区 0.02 合格，可作接替帧。
  // 中片坏区顶值 0.04 低于门槛且亮于暗片 0.02，故坏区由中片(order 1)接替。
  const run = buildRun({ sideFrames: ['亮片'], topLevel: 0.3, baseLevel: 0.07, midTop: 0.04, darkBase: 0.02 });
  const threshold = 0.05;
  const auto = compose(run, { threshold, overrides: new Map() }).verdict[0];
  assert.equal(auto.included, false);
  const forced = compose(run, { threshold, overrides: new Map([['亮片', true]]) });
  assert.equal(forced.verdict[0].included, true);
  assert.equal(forced.source[8 * W + 6], 1);  // 坏区仍由中片接替，亮片未填回
  assert.equal(forced.source[30 * W + 6], 0); // 好区亮片正常胜出
});

test('有效窗只剩一个时该区退选，强制保留也不填回', () => {
  const run = buildRun({ sideFrames: ['亮片'], baseLevel: 0.02 });
  // 令亮片好区第二窗的亮点下限无法满足，使可用证据只剩一个窗口。
  run.jitterConfig.get('亮片').find(r => r.id === '好区').windows[1].minBright = 99;
  const again = buildJitter(run.corrected, run.hot, run.jitterConfig, W, H);
  const decision = again.diagnostics.get('亮片').find(r => r.id === '好区');
  assert.equal(decision.excluded, true);
  assert.ok(decision.reason.includes('少于两个'));
  assert.equal(again.masks.get(0)[30 * W + 6], 1);
  const runWithMasks = { ...run, jitterMasks: again.masks, jitterDiagnostics: again.diagnostics };
  const forced = compose(runWithMasks, { threshold: 0.05, overrides: new Map([['亮片', true]]) });
  assert.notEqual(forced.source[30 * W + 6], 0); // 亮片被强制保留，好区仍不填回
});

test('未配置抖动的帧行为与旧规则一致（零掩膜、全帧天空取样）', () => {
  const frames = [
    { id: 'a', exposure: REF, rgba: makeFrame(W, H, flat(0.1)) },
    { id: 'b', exposure: REF, rgba: makeFrame(W, H, flat(0.2)) },
  ];
  const run = createRun({ width: W, height: H, reference: REF, frames, dark: [] });
  assert.equal(run.jitterMasks.get(0).reduce((s, v) => s + v, 0), 0);
  assert.equal(run.jitterDiagnostics.size, 0);
  const result = compose(run, { threshold: 0.5, overrides: new Map() });
  assert.equal(result.status, 'ready');
  assert.equal(result.source[0], 1);
});

test('汇总报告携带逐区逐窗诊断，点查可复核实际测量与原因', () => {
  const run = buildRun({ sideFrames: ['亮片'] });
  const result = compose(run, { threshold: 0.5, overrides: new Map() });
  const report = summarize(run, result);
  const bad = report.jitter['亮片'].find(r => r.id === '坏区');
  assert.equal(bad.excluded, true);
  assert.ok(bad.windows.some(w => w.status === 'anomaly' && w.reason === 'side-spread'));
  const full = inspectJitter(run, '亮片', '坏区', '坏区-w1');
  assert.ok(full.fractions.side >= 0.6);
  assert.ok(Number.isFinite(full.threshold) && Number.isFinite(full.background.fitted));
});
