import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frame } from '../stack/frame.js';
import { correct } from '../stack/correct.js';
import { diagnoseWindow } from '../stack/jitter/diagnostics.js';
import { parseJitter } from '../stack/jitter/config.js';
import { makeFrame, flat, paintLine, paintSideSpread, paintLongitudinal, combine } from './helpers.js';

const W = 64, H = 48, REF = 6;
const noDark = new Float32Array(W * H * 3);
function light(id, paint, exposure = REF) {
  return correct(frame({ id, exposure, rgba: makeFrame(W, H, paint) }, W * H, 0), noDark, REF);
}
// 窗口宽 26（偶数），几何中心 x=19 落在像素边界；length=8、半长 4，
// 像素中心沿方向的偏移为半整数，端像素偏移 6、7 对应端线外 2–3 像素。
const win = (over = {}) => ({ id: 'w1', x: 6, y: 17, width: 26, height: 11, dx: 1, dy: 0, length: 8, background: 0.02, minBright: 1, ...over });
const hotNone = new Uint8Array(W * H);
const CX = 19, CY = 22;

test('正常水平窗：沿预计方向、长度相符、集中在窄带，判 normal', () => {
  const f = light('a', combine(flat(0.02), paintLine(CX, CY, 9, 0.5)));
  const d = diagnoseWindow(f, win(), W, hotNone);
  assert.equal(d.status, 'normal');
  assert.ok(d.fractions.center >= 0.75, `center=${d.fractions.center}`);
  assert.ok(d.fractions.lengthRatio >= 0.8 && d.fractions.lengthRatio <= 1.1);
});

test('侧散窗：至少六成背景外信号均匀分到中心线两侧 2–3 像素平行条，判异常', () => {
  const f = light('a', combine(flat(0.02), paintSideSpread(CX, CY, 9, 0.5)));
  const d = diagnoseWindow(f, win(), W, hotNone);
  assert.equal(d.status, 'anomaly');
  assert.equal(d.reason, 'side-spread');
  assert.ok(d.fractions.side >= 0.6, `side=${d.fractions.side}`);
  assert.ok(d.fractions.sideBalance >= 0.5);
});

test('纵向异常窗：至少六成信号分到预计线段两端之外 2–3 像素处，判异常', () => {
  const f = light('a', combine(flat(0.02), paintLongitudinal(CX, CY, 9, 0.5)));
  const d = diagnoseWindow(f, win(), W, hotNone);
  assert.equal(d.status, 'anomaly');
  assert.equal(d.reason, 'longitudinal-spread');
  assert.ok(d.fractions.end >= 0.6, `end=${d.fractions.end}`);
  assert.ok(d.fractions.lengthRatio > 1.1);
});

test('竖直方向同样验收：正常纵向拖线保留，侧散拒绝', () => {
  const vw = win({ dx: 0, dy: 1 });
  // 竖直拖线：固定列 x=19，沿 y 方向占据中心上下各 4 像素（共 8 像素）。
  const normal = light('n', combine(flat(0.02), (x, y) => (x === 19 && Math.abs(y - 22) <= 4 ? 0.5 : 0)));
  const dn = diagnoseWindow(normal, vw, W, hotNone);
  assert.equal(dn.status, 'normal');
  // 侧散：主列 32%，左右相隔 2–3 像素的四条平行带各 17%，信号均匀分到两侧。
  const side = light('s', combine(flat(0.02), (x, y) => {
    if (Math.abs(y - 22) > 4) return 0;
    if (x === 19) return 0.16;
    if ([16, 17, 21, 22].includes(x)) return 0.22;
    return 0;
  }));
  const ds = diagnoseWindow(side, vw, W, hotNone);
  assert.equal(ds.status, 'anomaly');
  assert.equal(ds.reason, 'side-spread');
});
test('临界形状由诊断规则判定为 borderline，并保留全部测量供点查复核', () => {
  // 主线上 70%，单侧条 30%：既不满足 60% 侧散硬门槛，也不满足 75% 窄带。
  const f = light('a', combine(flat(0.02), (x, y) => {
    const dx = x + 0.5 - CX;
    if (Math.abs(dx) > 4.5) return 0;
    if (y === CY) return 0.7;
    if (y === CY + 2) return 0.3;
    return 0;
  }));
  const d = diagnoseWindow(f, win(), W, hotNone);
  assert.equal(d.status, 'borderline');
  assert.ok(d.fractions, 'borderline 也必须带测量值');
  assert.ok(Number.isFinite(d.fractions.side) && Number.isFinite(d.fractions.center));
});

test('热点像素不充当亮点：整条拖线落在热点上时没有可用亮点', () => {
  const f = light('a', combine(flat(0.02), paintLine(CX, CY, 9, 0.5)));
  const hot = new Uint8Array(W * H);
  for (let x = 15; x <= 23; x++) hot[CY * W + x] = 1;  const d = diagnoseWindow(f, win(), W, hot);
  assert.equal(d.status, 'invalid');
  assert.equal(d.reason, 'no-bright-point');
});

test('含原始裁切的窗口不能冒充好证据', () => {
  const rgba = makeFrame(W, H, combine(flat(0.02), paintLine(CX, CY, 9, 0.5)));
  // 直接在原始 sRGB 字节上制造一个饱和像素。
  const px = (CY * W + CX) * 4;
  rgba[px] = rgba[px + 1] = rgba[px + 2] = 255;
  const f = correct(frame({ id: 'c', exposure: REF, rgba }, W * H, 0), noDark, REF);
  const d = diagnoseWindow(f, win(), W, hotNone);
  assert.equal(d.status, 'invalid');
  assert.equal(d.reason, 'raw-clip');
});

test('没有高出背景的点不充当亮点', () => {
  const f = light('a', flat(0.02));
  const d = diagnoseWindow(f, win({ minBright: 1 }), W, hotNone);
  assert.equal(d.status, 'invalid');
  assert.equal(d.reason, 'no-bright-point');
});

test('可用亮点数下限生效：两个分离星点满足下限，一个则拒绝', () => {
  const twoStars = combine(flat(0.02), paintLine(12, CY, 1, 0.6), paintLine(26, CY, 1, 0.6));
  const ok = diagnoseWindow(light('a', twoStars), win({ minBright: 2 }), W, hotNone);
  assert.notEqual(ok.status, 'invalid');
  assert.ok(ok.brightPoints >= 2);
  const one = diagnoseWindow(light('b', combine(flat(0.02), paintLine(12, CY, 1, 0.6))), win({ minBright: 2 }), W, hotNone);
  assert.equal(one.status, 'invalid');
  assert.equal(one.reason, 'below-min-bright');
});

test('线性背景被拟合扣除：斜坡背景上的拖线仍判 normal', () => {
  const f = light('a', combine((x, y) => 0.02 + 0.0008 * x + 0.0004 * y, paintLine(CX, CY, 9, 0.5)));
  const d = diagnoseWindow(f, win({ background: 0.02 }), W, hotNone);
  assert.equal(d.status, 'normal');
  assert.ok(Math.abs(d.background.slopeX - 0.0008) < 0.0004);
});

test('配置校验：区域互不重叠、每区至少两个互不重叠窗口', () => {
  const base = { frame: 'f', regions: [{ id: 'r', x: 0, y: 0, width: 40, height: 30, windows: [
    { id: 'a', x: 2, y: 2, width: 8, height: 8, dx: 1, dy: 0, length: 4, background: 0.02, minBright: 1 },
    { id: 'b', x: 20, y: 2, width: 8, height: 8, dx: 1, dy: 0, length: 4, background: 0.02, minBright: 1 },
  ] }] };
  assert.equal(parseJitter([base], ['f'], W, H).size, 1);
  const overlap = structuredClone(base);
  overlap.regions[0].windows[1].x = 5;
  assert.throws(() => parseJitter([overlap], ['f'], W, H), /互不重叠/);
  const single = structuredClone(base);
  single.regions[0].windows.pop();
  assert.throws(() => parseJitter([single], ['f'], W, H), /至少/);
  const regionOverlap = structuredClone(base);
  regionOverlap.regions.push({ id: 'r2', x: 10, y: 5, width: 20, height: 10, windows: [
    { id: 'c', x: 11, y: 6, width: 8, height: 8, dx: 1, dy: 0, length: 4, background: 0.02, minBright: 1 },
    { id: 'd', x: 21, y: 6, width: 8, height: 8, dx: 1, dy: 0, length: 4, background: 0.02, minBright: 1 },
  ] });
  assert.throws(() => parseJitter([regionOverlap], ['f'], W, H), /抖动区域互不重叠/);
});
