import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { inspect } from '../stack/inspect.js';
import { calibrate } from '../stack/calibration.js';
import { cellWeights } from '../stack/grid.js';
import { measureStar, windowPixels, backgroundMedian } from '../stack/windows.js';
import { WIDTH, HEIGHT, nodeWindows, lightFrame, darkFrame, setTestPixel, FIXTURE } from './fixture.js';

const T_REF = 4, T_A = 8, T_B = 12;
const darks = () => [1, 2, 3].map(i => darkFrame(`暗场 ${i}`, 4));

function buildRun(frames, darkFrames = darks()) {
  return createRun({ width: WIDTH, height: HEIGHT, reference: T_REF, frames, dark: darkFrames });
}

function calibrationConfig(overrides = {}) {
  return { referenceId: '晴空', nodes: nodeWindows(), trust: { low: 0.1, high: 1.05 }, ...overrides };
}

function baseFrames(transmissionA, transmissionB, skyA = 1, skyB = 1) {
  return [
    lightFrame('晴空', T_REF, [1, 1, 1, 1], 1),
    lightFrame('薄云 A', T_A, transmissionA, skyA),
    lightFrame('薄云 B', T_B, transmissionB, skyB)
  ];
}

// 结点 0 的三个背景窗：(2..4,1..3)、(8..10,1..3)、(14..16,1..3)。
const nodeZeroBg = [{ x: 3, y: 2 }, { x: 9, y: 2 }, { x: 15, y: 2 }];
// 结点 0 的三个星窗：(2..4,6..8)、(8..10,6..8)、(14..16,6..8)。
const nodeZeroStar = [{ x: 3, y: 7 }, { x: 9, y: 7 }, { x: 15, y: 7 }];

test('通量：暗场校正亮度和减去按星窗面积折算的背景中位亮度', () => {
  const run = buildRun(baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]));
  const corrected = run.corrected[0];
  const darkSub = Float32Array.from(corrected.raw, (v, i) => Math.max(0, v - run.dark[i] * corrected.exposure));
  const win = nodeWindows()[0].stars[0];
  const starPixels = windowPixels(win.star, WIDTH, HEIGHT);
  const bgPixels = windowPixels(win.background, WIDTH, HEIGHT);
  const measured = measureStar(starPixels, bgPixels, darkSub, run.hot, corrected.clip);
  const bg = backgroundMedian(bgPixels, darkSub);
  let expected = 0;
  for (const p of starPixels) for (let c = 0; c < 3; c++) expected += darkSub[p * 3 + c];
  for (let c = 0; c < 3; c++) expected -= bg[c] * starPixels.length;
  assert.ok(measured.valid);
  assert.ok(Math.abs(measured.flux - expected) < 1e-9);
  // 4 秒参考帧、单位透过率：通量率应接近每颗星的设计通量率。
  assert.ok(Math.abs(measured.flux / T_REF - FIXTURE.STAR_RATE) / FIXTURE.STAR_RATE < 0.04);
});

test('不同曝光秒数先除秒数，同星之比恢复透过率', () => {
  const run = buildRun(baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]));
  const cal = calibrate(run, calibrationConfig());
  const nodeA = cal.frames[1].nodes[0];
  const nodeB = cal.frames[2].nodes[0];
  assert.equal(nodeA.validCount, 3);
  assert.ok(Math.abs(nodeA.typical - 0.5) / 0.5 < 0.04);
  assert.ok(Math.abs(nodeB.typical - 0.8) / 0.8 < 0.04);
  // 三颗星给出相同透过率时，中位数与最大值一致。
  assert.ok(Math.abs(nodeA.upper - nodeA.typical) < 1e-9);
});

test('中位数为典型透过率，最大值为保守上界', () => {
  // 两颗星被污染时只剩一颗好星，结点无效（少于两颗即排除）。
  const frames = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  for (const point of nodeZeroStar.slice(0, 2)) frames[1].rgba[(point.y * WIDTH + point.x) * 4] = 255;
  const run = buildRun(frames);
  const cal = calibrate(run, calibrationConfig());
  const node = cal.frames[1].nodes[0];
  assert.equal(node.valid, false);
  assert.equal(node.validCount, 1);

  // 三颗有效星给出不同透过率时：中位数是典型值，最大值是保守上界。
  const uneven = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  // A 的每个结点三颗星透过率分别为 0.4、0.5、0.6。
  uneven[1] = lightFrame('薄云 A', T_A, [0.5, 0.5, 0.5, 0.5], 1, [],
    [[0.8, 1, 1.2], [0.8, 1, 1.2], [0.8, 1, 1.2], [0.8, 1, 1.2]]);
  const run2 = buildRun(uneven);
  const cal2 = calibrate(run2, calibrationConfig());
  const node2 = cal2.frames[1].nodes[0];
  assert.equal(node2.validCount, 3);
  assert.ok(node2.upper > node2.typical);
  assert.ok(Math.abs(node2.upper - Math.max(...node2.ratios)) < 1e-9);
  assert.ok(Math.abs(node2.typical - 0.5) / 0.5 < 0.04);
});

test('星窗或背景窗内饱和/热像素仅排除该颗校准星', () => {
  const frames = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  // 结点 0 第一颗星的背景窗放一个饱和像素；另外两颗星仍干净，结点保持有效。
  const p = nodeZeroBg[0].y * WIDTH + nodeZeroBg[0].x;
  frames[1].rgba[p * 4] = 255;
  const run = buildRun(frames);
  const cal = calibrate(run, calibrationConfig());
  const node = cal.frames[1].nodes[0];
  assert.equal(node.validCount, 2);
  assert.equal(node.valid, true);
  // 再污染第二颗星的背景窗：只剩一颗好星，整个结点无效。
  const frames2 = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  for (const point of nodeZeroBg.slice(0, 2)) frames2[1].rgba[(point.y * WIDTH + point.x) * 4] = 255;
  const run3 = buildRun(frames2);
  const node3 = calibrate(run3, calibrationConfig()).frames[1].nodes[0];
  assert.equal(node3.validCount, 1);
  assert.equal(node3.valid, false);
  // 同一帧的其他结点三颗星都干净，保持有效。
  assert.equal(cal.frames[1].nodes[1].valid, true);
  assert.equal(cal.frames[1].nodes[1].validCount, 3);
});

test('好星不足两颗时整个结点无效，但只有得到正权重才排除该帧', () => {
  const frames = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  // A 的结点 0 三个背景窗中两个注入饱和像素，只剩一颗好星，结点无效；
  // 饱和是该帧属性，参考帧与 B 在同一结点仍有三颗好星。
  for (const point of nodeZeroBg.slice(0, 2)) frames[1].rgba[(point.y * WIDTH + point.x) * 4] = 255;
  const run = buildRun(frames);
  const cal = calibrate(run, calibrationConfig());
  assert.equal(cal.frames[1].nodes[0].valid, false);
  assert.equal(cal.frames[1].nodes[0].validCount, 1);
  assert.equal(cal.frames[2].nodes[0].valid, true);
  assert.equal(cal.frames[0].nodes[0].valid, true);
  assert.equal(cal.frames[0].nodes[1].valid, true);

  const settings = { threshold: 1, overrides: new Map(), calibration: calibrationConfig() };
  const result = compose(run, settings);
  // 左上格内像素：A 因带正权重的结点 0 无效而不竞争，B 仍可获选。
  const inside = inspect(run, result, 10, 10);
  assert.equal(inside.candidates[1].eligible, false);
  assert.equal(inside.candidates[1].reason, 'invalid-node');
  assert.ok(inside.candidates[2].eligible);
  // 右下结点 (44,28) 上结点 0 权重为零：A 的无效结点不参与，照常竞争。
  const atNode = inspect(run, result, 44, 28);
  assert.ok(atNode.candidates[1].eligible);
  // 右边界中点只有结点 1、3 带权重，同样不受结点 0 影响。
  const onEdge = inspect(run, result, 44, 15);
  assert.ok(onEdge.candidates[1].eligible);
});

test('暗场热点对所有帧永久排除该像素所在的校准星', () => {
  const frames = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  const run = buildRun(frames, [darkFrame('暗场', 1, nodeZeroBg)]);
  assert.equal(run.hot.reduce((sum, bit) => sum + bit, 0), nodeZeroBg.length);
  const cal = calibrate(run, calibrationConfig());
  // 热点落在背景窗：三帧在结点 0 的校准星都被排除，结点集体无效。
  for (const frame of cal.frames) assert.equal(frame.nodes[0].valid, false);
  // 其他结点不受影响。
  for (const frame of cal.frames) assert.equal(frame.nodes[1].valid, true);
});

test('双线性权重非负、和为一，格边只由边上结点决定', () => {
  const run = buildRun(baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]));
  const cal = calibrate(run, calibrationConfig());
  const center = cellWeights(cal.grid, 23, 15);
  assert.equal(center.length, 4);
  const sum = center.reduce((acc, c) => acc + c.w, 0);
  assert.ok(Math.abs(sum - 1) < 1e-12);
  assert.ok(center.every(c => c.w >= 0));
  // 落在左边界上：只有左侧两个结点有正权重。
  const edge = cellWeights(cal.grid, 2, 15);
  assert.equal(edge.length, 2);
  assert.ok(edge.every(c => c.node === 0 || c.node === 2));
  assert.ok(Math.abs(edge.reduce((acc, c) => acc + c.w, 0) - 1) < 1e-12);
  // 格网外没有权重。
  assert.equal(cellWeights(cal.grid, 0, 0), null);
});

test('两个透过率量与背景共用同一套权重', () => {
  const run = buildRun(baseFrames([0.5, 0.6, 0.7, 0.8], [0.8, 0.8, 0.8, 0.8]));
  const cal = calibrate(run, calibrationConfig());
  const corners = cellWeights(cal.grid, 23, 15);
  const frame = cal.frames[1];
  let typ = 0, up = 0;
  const bg = [0, 0, 0];
  for (const corner of corners) {
    const node = frame.nodes[corner.node];
    typ += node.typical * corner.w;
    up += node.upper * corner.w;
    for (let c = 0; c < 3; c++) bg[c] += node.background[c] * corner.w;
  }
  const point = inspect(run, compose(run, { threshold: 1, overrides: new Map(), calibration: calibrationConfig() }), 23, 15);
  const cand = point.candidates[1];
  assert.ok(Math.abs(cand.typical - typ) < 1e-9);
  assert.ok(Math.abs(cand.upper - up) < 1e-9);
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(cand.background[c] - bg[c]) < 1e-9);
});

test('局部透过率超出可信区间时该帧在该像素不竞争', () => {
  // A 在左上格的两个结点透过率都低于可信下界，使格内任一点插值均越界；右下格保持正常。
  const frames = baseFrames([0.05, 0.5, 0.05, 0.5], [0.8, 0.8, 0.8, 0.8]);
  const run = buildRun(frames);
  const config = calibrationConfig({ trust: { low: 0.2, high: 1.05 } });
  const result = compose(run, { threshold: 1, overrides: new Map(), calibration: config });
  // 左上格 A 的局部透过率低于可信下界。
  const point = inspect(run, result, 10, 10);
  assert.equal(point.candidates[1].eligible, false);
  assert.equal(point.candidates[1].reason, 'trust');
  // 右下格 A 的透过率在区间内，照常竞争。
  const other = inspect(run, result, 40, 26);
  assert.ok(other.candidates[1].eligible);
});

test('保守量与典型量选到不同原片，成片显示选中原片的典型量', () => {
  // 三颗校准星让中位数（典型）与最大值（上界）干净分离。
  // A（8 秒）：透过率 0.40/0.50/0.60，典型 0.50、上界 0.60；
  // B（12 秒）：透过率 0.32/0.34/0.36，典型 0.34、上界 0.36。
  // 保守口径 B 胜要求 uB/uA < T_A/T_B=2/3：0.36/0.60=0.60 满足；
  // 典型口径 A 胜要求 tB/tA > 2/3：0.34/0.50=0.68 满足。
  const frames = baseFrames([0.5, 0.5, 0.5, 0.5], [0.34, 0.34, 0.34, 0.34]);
  frames[1] = lightFrame('薄云 A', T_A, [0.5, 0.5, 0.5, 0.5], 1, [],
    [[0.8, 1, 1.2], [0.8, 1, 1.2], [0.8, 1, 1.2], [0.8, 1, 1.2]]);
  frames[2] = lightFrame('薄云 B', T_B, [0.34, 0.34, 0.34, 0.34], 1, [],
    [[0.941, 1, 1.059], [0.941, 1, 1.059], [0.941, 1, 1.059], [0.941, 1, 1.059]]);
  // 格中央测试像素：两张不同秒数曝光给相同的扣背景线性信号 s。
  const x = 23, y = 15, s = 0.3;
  setTestPixel(frames, x, y, [undefined, s, s]);
  const run = buildRun(frames);
  const cal = calibrate(run, calibrationConfig());
  const nodeA = cal.frames[1].nodes[0], nodeB = cal.frames[2].nodes[0];
  // 典型取中位、上界取最大，两量确实不同。
  assert.ok(nodeA.upper > nodeA.typical);
  assert.ok(nodeB.upper > nodeB.typical);

  const result = compose(run, { threshold: 1, overrides: new Map(), calibration: calibrationConfig() });
  const p = y * WIDTH + x;
  const point = inspect(run, result, x, y);

  // 用同一份结点估计分别按保守量与典型量排名（测试像素量化后的实际信号记为 signal）。
  const signal = cal.raw[2].darkSub[p * 3]; // 灰度写入，三通道相同
  const conservativeA = signal / (T_A * nodeA.upper), conservativeB = signal / (T_B * nodeB.upper);
  const typicalA = signal / (T_A * nodeA.typical), typicalB = signal / (T_B * nodeB.typical);
  assert.ok(conservativeB > conservativeA); // 保守量下 B 胜
  assert.ok(typicalA > typicalB);           // 典型量下 A 胜
  // 成片选源遵循保守量 → B。
  assert.equal(result.source[p], 2);
  assert.equal(point.source, '薄云 B');
  assert.ok(Math.abs(point.transmission.typical - nodeB.typical) < 1e-9);
  assert.ok(Math.abs(point.transmission.upper - nodeB.upper) < 1e-9);
  // 成片显示值 = 同一份扣背景颜色 / (典型透过率 × 秒数) + 晴空参考背景。
  const localTypical = point.transmission.typical;
  for (let c = 0; c < 3; c++) {
    const residual = Math.max(0, cal.raw[2].darkSub[p * 3 + c] - point.candidates[2].background[c]);
    const expected = residual / (T_B * localTypical) + result.calibration.referenceBackground[p * 3 + c];
    assert.ok(Math.abs(result.rgb[p * 3 + c] - expected) < 1e-7);
  }
});

test('点查与成片用同一份结果，可信来源都缺失处显示缺测', () => {
  const frames = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  // 左上结点的星窗与背景窗全部落入热点：参考帧、A、B 在该结点都没有有效星。
  const hotPoints = [...nodeZeroBg, ...nodeZeroStar];
  const run = buildRun(frames, [darkFrame('暗场', 1, hotPoints)]);
  const result = compose(run, { threshold: 1, overrides: new Map(), calibration: calibrationConfig() });
  const x = 10, y = 10, p = y * WIDTH + x;
  const point = inspect(run, result, x, y);
  assert.equal(point.missing, true);
  assert.equal(point.source, null);
  assert.equal(result.source[p], -1);
  // 缺测像素 rgb 保持零值，且计入 missing。
  for (let c = 0; c < 3; c++) assert.equal(result.rgb[p * 3 + c], 0);
  assert.ok(result.missing > 0);
});

test('格网覆盖范围外的像素没有权重，按缺测处理', () => {
  const run = buildRun(baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]));
  const result = compose(run, { threshold: 1, overrides: new Map(), calibration: calibrationConfig() });
  for (const [x, y] of [[0, 0], [47, 31]]) {
    const point = inspect(run, result, x, y);
    assert.equal(point.missing, true);
    assert.equal(point.source, null);
    assert.ok(point.candidates.every(c => !c.eligible && c.reason === 'outside-grid'));
  }
  // 结点位置本身在格网内，正常获选，不属缺测。
  const covered = inspect(run, result, 44, 28);
  assert.equal(covered.missing, false);
  assert.notEqual(covered.source, null);
});

test('原有的帧级与像素级排除仍然适用', () => {
  const frames = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  const run = buildRun(frames);
  const config = calibrationConfig();
  // 强制排除 B：任何像素都不能选到它。
  const excluded = compose(run, { threshold: 1, overrides: new Map([['薄云 B', false]]), calibration: config });
  assert.ok(!Array.from(excluded.source).includes(2));
  // 饱和像素不参选：把 A 在测试像素打饱和。
  const saturated = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  saturated[1].rgba[(15 * WIDTH + 23) * 4] = 255;
  const run2 = buildRun(saturated);
  const result2 = compose(run2, { threshold: 1, overrides: new Map(), calibration: config });
  const point = inspect(run2, result2, 23, 15);
  const clipped = point.candidates.find(c => c.id === '薄云 A');
  assert.equal(clipped.eligible, false);
  assert.equal(clipped.reason, 'clip');
});

test('无校正配置时保留原有合成行为', () => {
  const frames = baseFrames([0.5, 0.5, 0.5, 0.5], [0.8, 0.8, 0.8, 0.8]);
  const run = buildRun(frames);
  const result = compose(run, { threshold: 1, overrides: new Map() });
  assert.equal(result.status, 'ready');
  assert.equal(result.calibration, undefined);
  assert.ok(Array.from(result.source).some(v => v >= 0));
});
