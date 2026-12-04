import { runTimingVerification } from '../stack/timing/verify.js';

const asJson = process.argv.includes('--json');
const report = runTimingVerification();
const { narrative, checks, passed } = report;

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('== 掩星计时核对：两张重叠测量片 ==');
  console.log(`时间格 [${narrative.grid.start}, ${narrative.grid.end}] 等分为 ${narrative.grid.cells} 格，每格 ${narrative.grid.step}s`);
  console.log(`设定真值：掩星 [${narrative.truth.start}, ${narrative.truth.end}] = 边界 (${narrative.truth.i}, ${narrative.truth.j})`);
  for (const s of narrative.sheets) {
    console.log(`  ${s.id}: 开门 ${s.open}s → 关门 ${s.close}s（曝光 ${s.exposure}s），通量率 ${s.flux}，误差 ±${s.error}，有效轨迹像素 ${s.pixels}，天空中位 ${s.skyMedian.toFixed(5)}（天空窗 ${s.skyPixels} 像素），原片截断像素 ${s.clippedInFrame}`);
  }
  const b = narrative.both;
  console.log('\n-- 两片联合 --');
  console.log(`状态 ${b.status}；无掩星相容=${b.noOccultation.compatible}（最大残差 ${b.noOccultation.maxResidual.toFixed(4)}）；相容遮挡候选 ${b.candidateCount} 个`);
  for (const c of b.candidates) console.log(`  保留候选 (${c.i},${c.j}) [${c.start}, ${c.end}] 最大残差 ${c.maxResidual.toFixed(5)}`);
  console.log(`相容起止极值：起 ${b.extrema.start.earliest.time}–${b.extrema.start.latest.time}s，止 ${b.extrema.end.earliest.time}–${b.extrema.end.latest.time}s`);
  console.log('格标签：' + b.cells.map(c => `${c.index}:${c.label === 'extinct' ? '灭' : c.label === 'possible' ? '可' : c.label === 'bright' ? '亮' : '缺'}`).join(' '));
  console.log(`真值候选审计最大残差 ${b.auditTruthMaxResidual.toFixed(6)}（误差限 0.02）`);
  console.log('排除候选 (35,90) 的超差定位：');
  for (const r of b.rejectedStartDetail) {
    const label = String(r.sheet).includes(' B') ? 'B' : 'A';
    console.log(`  片${label} (${r.x},${r.y}) 测量=${r.measured.toFixed(4)} 预测=${r.predicted.toFixed(4)} 限=±${r.error} 残差=${r.residual.toFixed(4)}`);
  }
  const a = narrative.onlyA;
  console.log('\n-- 移除第二张（仅 A）--');
  console.log(`状态 ${a.status}；相容候选 ${a.candidateCount} 个：${a.pairs.map(p => `(${p[0]},${p[1]})`).join(' ')}`);
  console.log(`范围变宽：起 ${a.extrema.start.earliest.time}–${a.extrema.start.latest.time}s，止 ${a.extrema.end.earliest.time}–${a.extrema.end.latest.time}s`);
  console.log('格标签：' + a.labels.map(c => `${c.index}:${c.label === 'extinct' ? '灭' : c.label === 'possible' ? '可' : c.label === 'bright' ? '亮' : '缺'}`).join(' '));
  console.log(`\n自检 ${narrative.checksPassed}/${narrative.checksTotal} 通过`);
  for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `  ::  ${JSON.stringify(c.detail)}`}`);
}
if (!passed) {
  console.error('\n计时核对存在失败项');
  process.exitCode = 1;
}
