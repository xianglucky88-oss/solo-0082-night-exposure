// 双轨分层验收：用带偏移的两张短片复算所有规则，全部通过才以 0 退出。
import { buildDualTrack, render, inspectDual, statusCounts, STATUS, DeliveryError } from '../stack/dual-track.js';
import { allocateChannel } from '../stack/dual-allocate.js';
import { sampleDual, geometry, BG, WIDTH, HEIGHT } from '../stack/dual-demo-field.js';

const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
}
const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const closeAll = (xs, ys, tol = 1e-6) => xs.every((v, i) => close(v, ys[i], tol));
const index = (x, y) => y * WIDTH + x;
const rgbAt = (arr, p) => [arr[p * 3], arr[p * 3 + 1], arr[p * 3 + 2]];

const sample = sampleDual();
const result = buildDualTrack(sample);
const [s1, s2] = result.scales;

// 1. 三帧背景窗逐通道中位数：合成场背景窗铺的是 BG（短片为 0.5*BG）。
check('三帧背景均按各自背景窗中位数估计',
  closeAll(result.backgrounds[0], BG, 0.01) &&
  closeAll(result.backgrounds[1], BG.map(v => v * 0.5), 0.01) &&
  closeAll(result.backgrounds[2], BG.map(v => v * 0.5), 0.01),
  JSON.stringify(result.backgrounds));

// 2. 半曝光短片定标：比例应恢复到 2（曝光尺度倒数），且为非负。
check('定标比例非负并恢复曝光尺度（k≈2）', s1 >= 0 && s2 >= 0 && close(s1, 2, 0.05) && close(s2, 2, 0.05), `k1=${s1}, k2=${s2}`);

// 2b. 对调定标窗里的强弱（改用中性 B 组窗），比例应保持一致。
const alt = buildDualTrack({ ...sample, calibration: sample.calibrationAlt });
check('对调强弱定标窗后比例仍一致', close(alt.scales[0], s1, 0.05) && close(alt.scales[1], s2, 0.05),
  `A:(${s1},${s2}) B:(${alt.scales[0]},${alt.scales[1]})`);

// 3. 同一交点三色归属不同：红主要归轨一、绿主要归轨二、蓝按预测比例共享。
const cp = index(...geometry.crossPixel);
const l1 = rgbAt(result.layers[0], cp);
const l2 = rgbAt(result.layers[1], cp);
check('交点红通道主归轨一', l1[0] > l2[0] * 3, `r: t1=${l1[0]}, t2=${l2[0]}`);
check('交点绿通道主归轨二', l2[1] > l1[1] * 3, `g: t1=${l1[1]}, t2=${l2[1]}`);
check('交点蓝通道两路共享且为正', l1[2] > 0 && l2[2] > 0 && Math.abs((l1[2] + l2[2]) - 0.3) < 0.02,
  `b: t1=${l1[2]}, t2=${l2[2]}`);
// 逐色复算：预测与实际一致时各取预测（背景估计带噪声，放宽到 1%）。
const pred1 = result.scales[0] * result.refSignals[0][cp * 3 + 0];
const pred2 = result.scales[1] * result.refSignals[1][cp * 3 + 0];
check('交点红通道预测与实际相符各取预测', close(l1[0], pred1, 0.01) && close(l2[0], pred2, 0.01),
  `pred=(${pred1},${pred2})`);

// 4. 两参考蓝通道均无信号而主片有蓝：整蓝留给底图，两路不凭空增亮。
const zb = index(...geometry.zeroBluePixel);
check('零参照通道留给原片底图',
  result.layers[0][zb * 3 + 2] === 0 && result.layers[1][zb * 3 + 2] === 0 &&
  close(result.base[zb * 3 + 2], sample.main.rgb[zb * 3 + 2], 1e-6),
  `baseB=${result.base[zb * 3 + 2]}, mainB=${sample.main.rgb[zb * 3 + 2]}`);

// 5. 主片饱和像素：不拆分，标记 INSEPARABLE，底图保留原值。
const ms = index(...geometry.mainSaturated);
check('主片饱和点标记无法分离', result.status[ms] === STATUS.INSEPARABLE);
check('饱和点整像素留在底图', closeAll(rgbAt(result.base, ms), rgbAt(sample.main.rgb, ms)));

// 5b. 短片参考饱和：同样不拆分。
const rs = index(...geometry.ref2Saturated);
check('短片饱和点标记无法分离', result.status[rs] === STATUS.INSEPARABLE);
check('短片饱和点整像素留在底图', closeAll(rgbAt(result.base, rs), rgbAt(sample.main.rgb, rs)));

// 5c. 原有排除点不拆分。
const me = index(...geometry.mainExcluded);
check('原有排除点标记无法分离', result.status[me] === STATUS.INSEPARABLE);

// 6. 落在移动后空边的像素：标记 MISSING_REF，原像素留在底图，不循环补入。
const e1 = index(...geometry.missingRef1);
const e2 = index(...geometry.missingRef2);
check('空边像素标记缺参考', result.status[e1] === STATUS.MISSING_REF && result.status[e2] === STATUS.MISSING_REF);
check('空边像素原像素留在底图',
  closeAll(rgbAt(result.base, e1), rgbAt(sample.main.rgb, e1)) &&
  closeAll(rgbAt(result.base, e2), rgbAt(sample.main.rgb, e2)));
check('空边对应参考无覆盖（不循环补入）',
  result.alignedReferences[0].coverage[e1] === 0 && result.alignedReferences[1].coverage[e2] === 0);

// 7. 全画幅逐像素复合严格还原原暗场校正结果（两轨都开）。
const both = render(result, { trail1: true, trail2: true });
let maxError = 0;
for (let i = 0; i < both.length; i++) maxError = Math.max(maxError, Math.abs(both[i] - sample.main.rgb[i]));
check('两轨都开：线性加回逐像素还原主片', maxError < 1e-6, `maxError=${maxError}`);

// 8. 只开一轨：底图 + 该轨；关掉的轨分量消失，其余像素仍等于主片。
const only1 = render(result, { trail1: true, trail2: false });
const only2 = render(result, { trail1: false, trail2: true });
const none = render(result, { trail1: false, trail2: false });
let only1Ok = true; let only2Ok = true; let noneOk = true; let removedOk = true;
for (let p = 0; p < result.size; p++) {
  for (let c = 0; c < 3; c++) {
    const i = p * 3 + c;
    if (!close(only1[i], result.base[i] + result.layers[0][i])) only1Ok = false;
    if (!close(only2[i], result.base[i] + result.layers[1][i])) only2Ok = false;
    if (!close(none[i], result.base[i])) noneOk = false;
    if (only1[i] > sample.main.rgb[i] + 1e-9 || only2[i] > sample.main.rgb[i] + 1e-9) removedOk = false;
  }
}
check('只开轨一：底图加轨一', only1Ok);
check('只开轨二：底图加轨二', only2Ok);
check('两轨都关：仅底图且不超过主片', noneOk && removedOk);

// 9. 非负性：两层与底图处处非负。
let nonNegative = true;
for (const arr of [result.layers[0], result.layers[1], result.base]) for (const v of arr) if (v < -1e-12) nonNegative = false;
check('两路分量与底图逐像素非负', nonNegative);

// 10. 残差分配规则的独立代数复算（欠预测与过预测）。
const under = allocateChannel(0.4, 0.1, 0.1);
check('欠预测按预测比例整分且不超实际', close(under.a, 0.2) && close(under.b, 0.2) && close(under.a + under.b, 0.4));
const over = allocateChannel(0.3, 0.4, 0.2);
check('过预测按比例在实际值内配给', close(over.a, 0.2) && close(over.b, 0.1) && close(over.a + over.b, 0.3));
const zeroRef = allocateChannel(0.25, 0.3, 0);
check('零参照轨不领该通道', zeroRef.b === 0 && close(zeroRef.a, 0.25) && zeroRef.base === 0);
const bothZero = allocateChannel(0.25, 0, 0);
check('两参考皆零信号时整色留底图', bothZero.a === 0 && bothZero.b === 0 && close(bothZero.base, 0.25));

// 11. 无有效背景 / 无可拟合非零参考：拒绝交付。
// 取一个落在短片二移动后空边（竖带底端 y=33）的窗口，该帧在窗内无覆盖。
const edgeWindow = { x0: 22, y0: 32, x1: 22, y1: 33 };
let bgRejected = false;
try { buildDualTrack({ ...sample, backgroundWindow: edgeWindow }); } catch (err) { bgRejected = err instanceof DeliveryError; }
check('背景窗无有效参考时拒绝交付', bgRejected);

const blank = new Uint8Array(result.size);
let fitRejected = false;
try {
  buildDualTrack({ ...sample, calibration: [blank, sample.calibration[1]] });
} catch (err) { fitRejected = err instanceof DeliveryError; }
check('某轨无可拟合非零参考时拒绝交付', fitRejected);

// 12. 点查可核对实际归属。
const probe = inspectDual(result, geometry.crossPixel[0], geometry.crossPixel[1]);
let probeConservation = true;
for (const row of probe.channels) {
  const c = { r: 0, g: 1, b: 2 }[row.channel];
  const rebuilt = row.base + row.layers[0] + row.layers[1];
  if (!close(rebuilt, sample.main.rgb[cp * 3 + c], 1e-6)) probeConservation = false;
}
check('点查返回逐色实际值、预测值与两路归属',
  probe.status === 'CROSS' && probe.channels.length === 3 && probeConservation &&
  close(probe.channels[0].layers[0], l1[0], 1e-9),
  JSON.stringify(probe.channels.map(r => [r.channel, r.actual, r.predicted, r.layers])));

// 13. 状态统计齐全。
const counts = statusCounts(result);
check('状态统计覆盖全部类别且无越界状态', Object.keys(STATUS).every(key => Number.isInteger(counts[key])) &&
  counts.INSEPARABLE >= 3 && counts.MISSING_REF >= 2 && counts.CROSS >= 1,
  JSON.stringify(counts));

const failed = checks.filter(row => !row.ok);
console.log(`双轨分层验收：${checks.length - failed.length}/${checks.length} 通过`);
for (const row of checks) console.log(`${row.ok ? 'PASS' : 'FAIL'}  ${row.name}${row.detail ? `  (${row.detail})` : ''}`);
if (failed.length) process.exit(1);
