import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyArcPlan,
  inspectArcPoint,
  listOneSwitchHandoffs,
  planArcHandoff,
  validateArcPlan
} from '../stack/arc-handoff.js';
import {
  ARC_VERIFICATION_SPEC,
  createFourExposureArcCase,
  deleteArcCandidate,
  naiveBrightestSequence
} from '../stack/arc-scenario.js';
import { encode } from '../stack/srgb.js';
import { linearRgbToRgba, sourceColorRgba, writePng } from './png-writer.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'artifacts', 'arc-handoff');
const spec = ARC_VERIFICATION_SPEC;

function planSummary(plan) {
  if (plan.status === 'blocked') {
    return {
      status: 'blocked',
      message: plan.message,
      emptyCandidatePathIndexes: plan.emptyCandidatePathIndexes
    };
  }
  return {
    status: 'complete',
    changes: plan.changes,
    cost: plan.cost,
    tieKey: plan.tieKey,
    assignments: Array.from(plan.assignments),
    segments: plan.segments,
    switches: plan.switches.map(sw => ({
      at: sw.at,
      pixel: sw.pixel,
      x: sw.x,
      y: sw.y,
      from: sw.from,
      to: sw.to,
      fromOrdinal: sw.fromOrdinal,
      toOrdinal: sw.toOrdinal,
      cost: sw.cost,
      rgbDifference: sw.rgbDifference,
      fromLinearRgb: sw.fromLinearRgb,
      toLinearRgb: sw.toLinearRgb,
      mixedLinearRgb: sw.mixedLinearRgb
    }))
  };
}

function scaleNearest(rgba, width, height, scale) {
  const outW = width * scale;
  const outH = height * scale;
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const sx = Math.floor(x / scale);
      const sy = Math.floor(y / scale);
      const src = (sy * width + sx) * 4;
      const dst = (y * outW + x) * 4;
      out[dst] = rgba[src];
      out[dst + 1] = rgba[src + 1];
      out[dst + 2] = rgba[src + 2];
      out[dst + 3] = rgba[src + 3];
    }
  }
  return { rgba: out, width: outW, height: outH };
}

function arcPlanImage(caseData, plan) {
  const { width, height } = spec;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    rgba[p * 4] = 18;
    rgba[p * 4 + 1] = 20;
    rgba[p * 4 + 2] = 28;
    rgba[p * 4 + 3] = 255;
  }
  const palette = [
    [86, 196, 255],
    [126, 232, 128],
    [255, 196, 84],
    [236, 128, 255]
  ];
  plan.assignments.forEach((e, i) => {
    const p = caseData.path[i];
    const [r, g, b] = palette[e % palette.length];
    rgba[p * 4] = r;
    rgba[p * 4 + 1] = g;
    rgba[p * 4 + 2] = b;
    rgba[p * 4 + 3] = 255;
    if (plan.handoffAt[i] >= 0) {
      rgba[p * 4] = 255;
      rgba[p * 4 + 1] = 244;
      rgba[p * 4 + 2] = 120;
    }
  });
  return rgba;
}

function handoffContactSheet(caseData, arcResult, plan, scale = 24, pad = 12) {
  const sw = plan.switches[0];
  const p = sw.pixel;
  const x = sw.x;
  const y = sw.y;
  const sampleSize = 3;
  const half = 1;
  const blocks = [
    { title: 'E0', frame: caseData.exposures[sw.from], label: 'old' },
    { title: 'E2', frame: caseData.exposures[sw.to], label: 'new' },
    { title: 'MIX', rgb: arcResult.rgb, label: '50/50 linear' }
  ];
  const cellW = sampleSize * scale;
  const cellH = sampleSize * scale;
  const width = pad + blocks.length * (cellW + pad);
  const height = pad + cellH + 42;
  const rgba = new Uint8ClampedArray(width * height * 4).fill(0);
  for (let i = 0; i < width * height; i++) rgba[i * 4 + 3] = 255;
  blocks.forEach((block, bi) => {
    const originX = pad + bi * (cellW + pad);
    const originY = pad + 18;
    for (let sy = -half; sy <= half; sy++) {
      for (let sx = -half; sx <= half; sx++) {
        const px = x + sx;
        const py = y + sy;
        const pp = py * spec.width + px;
        let color;
        if (block.rgb) color = [block.rgb[pp * 3], block.rgb[pp * 3 + 1], block.rgb[pp * 3 + 2]];
        else color = [block.frame.rgb[pp * 3], block.frame.rgb[pp * 3 + 1], block.frame.rgb[pp * 3 + 2]];
        const byte = color.map(encode);
        for (let yy = 0; yy < scale; yy++) {
          for (let xx = 0; xx < scale; xx++) {
            const dx = originX + (sx + half) * scale + xx;
            const dy = originY + (sy + half) * scale + yy;
            const o = (dy * width + dx) * 4;
            rgba[o] = byte[0]; rgba[o + 1] = byte[1]; rgba[o + 2] = byte[2]; rgba[o + 3] = 255;
          }
        }
      }
    }
  });
  return { rgba, width, height };
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const checks = [];
  const check = (name, fn) => {
    fn();
    checks.push({ name, ok: true });
    console.log(`✓ ${name}`);
  };

  const caseData = createFourExposureArcCase();
  const { run, path, base } = caseData;
  const plannerInput = {
    width: spec.width,
    height: spec.height,
    path,
    exposures: caseData.exposures,
    hot: run.hot,
    minLinearLuminance: spec.minLinearLuminance
  };

  // Check 1: ordinary per-pixel brightest selection oscillates along the arc.
  const naive = naiveBrightestSequence(caseData);
  const naiveLabels = naive.map(item => item.exposureIndex);
  const expectedNaive = [0, 1, 0, 1, 0, 1, 2, 1, 2, 3, 2, 3];
  check('逐像素取亮在相邻原片之间来回跳', () => {
    assert.deepEqual(naiveLabels, expectedNaive, `naive=${naiveLabels.join(',')}`);
    let reversals = 0;
    for (let i = 2; i < naiveLabels.length; i++) {
      if (naiveLabels[i] === naiveLabels[i - 2] && naiveLabels[i - 1] !== naiveLabels[i]) reversals++;
    }
    assert.ok(reversals >= 3, `回跳次数不足: ${reversals}`);
  });

  const plan = planArcHandoff(plannerInput);
  assert.equal(plan.status, 'complete', plan.message);
  assert.deepEqual(validateArcPlan(plan, plannerInput), []);

  // Check 2: one change has multiple legal positions for the same E0->E2 pair,
  // and their linear RGB L1 costs are different.
  const oneSwitch = listOneSwitchHandoffs(plannerInput);
  const e0e2 = oneSwitch.filter(item => item.from === 0 && item.to === 2);
  const candidatePositions = e0e2.map(item => ({ at: item.at, x: item.x, y: item.y, cost: item.cost }));
  check('一次更换存在两个以上候选交接位置且线性差不同', () => {
    assert.ok(e0e2.length >= 2, `E0->E2 candidates=${JSON.stringify(candidatePositions)}`);
    const costs = new Set(e0e2.map(item => item.cost.toFixed(12)));
    assert.ok(costs.size >= 2, '候选位置的线性差完全相同');
  });

  check('最少更换优先，并在同代价下按序号/位置字典序选出唯一方案', () => {
    assert.equal(plan.changes, 1);
    assert.deepEqual(plan.tieKey, [0, 5, 2]);
    const minimumCost = Math.min(...oneSwitch.map(item => item.cost));
    assert.ok(Math.abs(plan.cost - minimumCost) < 1e-12);
    assert.equal(plan.switches[0].at, 5);
    assert.equal(plan.switches[0].from, 0);
    assert.equal(plan.switches[0].to, 2);
  });

  // Render the complete handed-off image; outside arc remains the old composite.
  const arcResult = applyArcPlan(base, plan, run);
  const handoffPoint = inspectArcPoint(arcResult, run, plan.switches[0].x, plan.switches[0].y);
  check('交接首像素点查可辨认两张各占一半的原片', () => {
    assert.equal(handoffPoint.role, 'handoff');
    assert.equal(handoffPoint.sources.length, 2);
    assert.deepEqual(handoffPoint.sources.map(s => s.exposureIndex), [0, 2]);
    assert.ok(handoffPoint.sources.every(s => s.weight === 0.5));
    assert.equal(handoffPoint.sources[0].id, '四曝 01');
    assert.equal(handoffPoint.sources[1].id, '四曝 03');
    for (let c = 0; c < 3; c++) {
      const expected = (handoffPoint.sources[0].linearRgb[c] + handoffPoint.sources[1].linearRgb[c]) / 2;
      assert.ok(Math.abs(handoffPoint.outputLinearRgb[c] - expected) < 1e-7);
    }
  });
  const runwayIndex = plan.switches[0].at + 1;
  const segmentPoint = inspectArcPoint(
    arcResult,
    run,
    spec.pathStartX + runwayIndex,
    spec.pathY
  );
  check('非交接弧像素只使用选定的一张曝光', () => {
    assert.equal(segmentPoint.role, 'segment');
    assert.equal(segmentPoint.pathIndex, runwayIndex);
    assert.equal(segmentPoint.sources.length, 1);
    assert.equal(segmentPoint.sources[0].exposureIndex, 2);
  });
  const outsidePoint = inspectArcPoint(arcResult, run, 0, 0);
  check('弧外点查沿用原合成来源', () => {
    assert.equal(outsidePoint.onArc, false);
    assert.ok(outsidePoint.source !== null);
  });

  // Check 3a: delete one qualified bridge candidate at i=4.  The old one-change
  // optimum is no longer legal; the solver must increase to two changes.
  const increaseCase = deleteArcCandidate(caseData, spec.increaseDeletion.pathIndex, spec.increaseDeletion.exposureIndex);
  const increaseInput = { ...plannerInput, exposures: increaseCase.exposures };
  const increasePlan = planArcHandoff(increaseInput);
  assert.equal(increasePlan.status, 'complete', increasePlan.message);
  assert.deepEqual(validateArcPlan(increasePlan, increaseInput), []);
  check('删去桥接候选 i=4/E0 后更换次数由 1 增至 2', () => {
    assert.equal(increasePlan.changes, 2);
    assert.deepEqual(increasePlan.tieKey, [0, 1, 1, 7, 2]);
    assert.deepEqual(increasePlan.switches.map(s => [s.at, s.from, s.to]), [[1, 0, 1], [7, 1, 2]]);
  });

  // Check 3b: deleting the critical first-run bridge at i=1 makes a complete
  // hand-off impossible; the caller must keep the old image and not draw a part.
  const blockedCase = deleteArcCandidate(caseData, spec.blockedDeletion.pathIndex, spec.blockedDeletion.exposureIndex);
  const blockedInput = { ...plannerInput, exposures: blockedCase.exposures };
  const blockedPlan = planArcHandoff(blockedInput);
  check('删去关键桥接候选 i=1/E0 后明确无法完整交接且拒绝分段', () => {
    assert.equal(blockedPlan.status, 'blocked');
    assert.match(blockedPlan.message, /无法完成严格递增交接/);
    assert.throws(() => applyArcPlan(base, blockedPlan, run), /没有完整弧交接方案/);
  });

  // Literally remove one qualified bridge pixel from the available raster
  // candidates (same effect as a permanent pixel exclusion such as hot mask).
  const removedBridgeMask = new Uint8Array(run.hot);
  removedBridgeMask[path[spec.increaseDeletion.pathIndex]] = 1;
  const removedBridgePlan = planArcHandoff({ ...plannerInput, hot: removedBridgeMask });
  check('整体删去合格桥接像素 i=4 后不能假装分段完成', () => {
    assert.equal(removedBridgePlan.status, 'blocked');
    assert.ok(removedBridgePlan.emptyCandidatePathIndexes.includes(spec.increaseDeletion.pathIndex));
  });

  // A different deletion at the chosen handoff i=5 simply reroutes the one
  // change to the next legal candidate i=4; it must not use the removed pixel.
  const rerouteCase = deleteArcCandidate(caseData, plan.switches[0].at, plan.switches[0].from);
  const reroutePlan = planArcHandoff({ ...plannerInput, exposures: rerouteCase.exposures });
  check('移除选中交接位后不会继续使用该不合格桥接像素', () => {
    assert.equal(reroutePlan.status, 'complete');
    assert.equal(reroutePlan.changes, 1);
    assert.equal(reroutePlan.switches[0].at, 4);
    assert.deepEqual(validateArcPlan(reroutePlan, { ...plannerInput, exposures: rerouteCase.exposures }), []);
  });

  // Artifacts.
  await writeFile(resolve(outDir, 'verification-report.json'), JSON.stringify({
    spec,
    checks,
    naiveSequence: naive,
    selectedPlan: planSummary(plan),
    oneSwitchE0E2Candidates: e0e2.map(item => ({
      at: item.at, x: item.x, y: item.y, from: item.from, to: item.to,
      cost: item.cost, rgbDifference: item.rgbDifference
    })),
    allOneSwitchCandidates: oneSwitch,
    handoffPoint,
    segmentPoint,
    outsidePoint,
    afterBridgeDeletionIncrease: planSummary(increasePlan),
    afterCriticalBridgeDeletionBlocked: planSummary(blockedPlan),
    afterBridgePixelRemovedBlocked: planSummary(removedBridgePlan),
    afterSelectedHandoffDeletionReroute: planSummary(reroutePlan),
    artifacts: [
      'VERIFICATION.md', 'point-check.json',
      'old-composite.png', 'arc-handoff-final.png', 'arc-plan-map.png',
      'handoff-point-contact.png', 'exposure-01.png', 'exposure-02.png',
      'exposure-03.png', 'exposure-04.png', 'arc-handoff-zoom.png'
    ]
  }, null, 2));
  await writeFile(resolve(outDir, 'point-check.json'), JSON.stringify({
    handoff: handoffPoint,
    runwaySegment: segmentPoint,
    outsideArc: outsidePoint
  }, null, 2));

  const fmt = value => Number(value).toFixed(6);
  const markdown = [
    '# 星弧交接 · 四张重叠曝光核对',
    '',
    `- 画幅：${spec.width}×${spec.height}；弧长：${spec.length}；线性亮度下限：${spec.minLinearLuminance}`,
    `- 选中方案：${plan.changes} 次更换；交接路径序号 i=${plan.switches[0].at}，坐标 (${plan.switches[0].x}, ${plan.switches[0].y})；输入曝光序号（0 基）E${plan.switches[0].from} → E${plan.switches[0].to}（对应原片“四曝 ${String(plan.switches[0].from + 1).padStart(2, '0')}”→“四曝 ${String(plan.switches[0].to + 1).padStart(2, '0')}”）`,
    `- 最小代价：Σ 线性 RGB 绝对差 = ${fmt(plan.cost)}`,
    '',
    '## 1. 逐像素取亮会来回跳',
    '',
    `朴素逐像素最亮来源序号（0 基）：\`${naiveLabels.join(' → ')}\``,
    '',
    '该序列在 E0/E1 间交替，并出现 E2→E1→E2、E3→E2→E3 回跳；严格递增弧规划不会沿这些原片来回切换。',
    '',
    '## 2. 一次更换的两个候选交接位置',
    '',
    '同一对 E0→E2 的合法候选：',
    '',
    '| 弧序号 i | 坐标 | 两张线性 RGB 绝对差之和 |',
    '| --- | --- | ---: |',
    ...e0e2.map(item => `| ${item.at} | (${item.x}, ${item.y}) | ${fmt(item.cost)} |`),
    '',
    `代价最小位置为 i=${plan.switches[0].at}；所有同更换次数、同代价方案再按输入曝光序号和切换位置的字典序唯一确定。`,
    '',
    '## 3. 删除合格桥接像素',
    '',
    `- 删除 \`${spec.increaseDeletion.pathIndex}\` 位的 E${spec.increaseDeletion.exposureIndex} 候选（标记该原片像素排除）后：${increasePlan.changes} 次更换，方案键 \`${JSON.stringify(increasePlan.tieKey)}\`，切换为 ${increasePlan.switches.map(s => `E${s.from}@i=${s.at}→E${s.to}`).join('、')}（序号均为 0 基）。`,
    `- 删除 \`${spec.blockedDeletion.pathIndex}\` 位的 E${spec.blockedDeletion.exposureIndex} 桥接候选后：${blockedPlan.message}；调用方保留旧图且拒绝局部绘制。`,
    `- 将桥接像素 i=${spec.increaseDeletion.pathIndex} 整体设为永久排除点后：${removedBridgePlan.message}；该位置无任何候选曝光。`,
    `- 额外删除已选中的 i=${plan.switches[0].at}/E0 后，规划器改选 i=${reroutePlan.switches[0].at}，不会继续使用不合格像素。`,
    '',
    '## 4. 交接首像素点查',
    '',
    `坐标 (${handoffPoint.x}, ${handoffPoint.y}) 为混合首像素：`,
    '',
    ...handoffPoint.sources.map(source => `- ${source.id}，权重 ${source.weight}，线性 RGB = \`[${source.linearRgb.map(fmt).join(', ')}]\`，sRGB 字节 = \`[${source.srgbRgb.join(', ')}]\``),
    `- 成片线性 RGB = \`[${handoffPoint.outputLinearRgb.map(fmt).join(', ')}]\`（两张线性值各半）。`,
    '',
    '## 自动核对项',
    '',
    ...checks.map(check => `- [x] ${check.name}`),
    '',
    '图像证据：`old-composite.png`（旧逐像素合成）、`arc-handoff-final.png`（弧交接成片）、`arc-plan-map.png` / `arc-handoff-zoom.png`（方案标记）、`handoff-point-contact.png`（交接邻域放大）、`exposure-01..04.png`（四张原片线性编码预览）。',
    ''
  ].join('\n');
  await writeFile(resolve(outDir, 'VERIFICATION.md'), markdown);

  await writePng(resolve(outDir, 'old-composite.png'), {
    width: spec.width, height: spec.height,
    rgba: linearRgbToRgba(base.rgb, spec.width, spec.height)
  });
  await writePng(resolve(outDir, 'arc-handoff-final.png'), {
    width: spec.width, height: spec.height,
    rgba: linearRgbToRgba(arcResult.rgb, spec.width, spec.height)
  });
  await writePng(resolve(outDir, 'arc-plan-map.png'), {
    width: spec.width, height: spec.height,
    rgba: arcPlanImage(caseData, plan)
  });
  const zoom = scaleNearest(arcPlanImage(caseData, plan), spec.width, spec.height, 24);
  await writePng(resolve(outDir, 'arc-handoff-zoom.png'), zoom);
  const contact = handoffContactSheet(caseData, arcResult, plan);
  await writePng(resolve(outDir, 'handoff-point-contact.png'), contact);
  for (let j = 0; j < caseData.exposures.length; j++) {
    await writePng(resolve(outDir, `exposure-0${j + 1}.png`), {
      width: spec.width, height: spec.height,
      rgba: linearRgbToRgba(caseData.exposures[j].rgb, spec.width, spec.height)
    });
  }
  await writePng(resolve(outDir, 'arc-source-map.png'), {
    width: spec.width, height: spec.height,
    rgba: sourceColorRgba(arcResult.source, spec.width, spec.height)
  });

  console.log(`\n全部 ${checks.length} 项核对通过`);
  console.log(`报告与图像已写入 ${outDir}`);
  console.log(`选中方案: ${plan.changes} 次更换; 交接位 i=${plan.switches[0].at} (${plan.switches[0].x},${plan.switches[0].y}); E0 -> E2; 线性 RGB 差合计 ${plan.cost.toFixed(6)}`);
  console.log(`E0/E2 候选位置: ${candidatePositions.map(c => `i=${c.at}@(${c.x},${c.y}) cost=${c.cost.toFixed(4)}`).join('; ')}`);
}

main().catch(error => {
  console.error('\n弧交接核对失败：');
  console.error(error);
  process.exitCode = 1;
});
