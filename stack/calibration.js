import { median } from './median.js';
import { windowPixels, measureStar } from './windows.js';
import { gridStructure, cellWeights } from './grid.js';

// 一张帧在一个结点上的小窗测量：逐颗校准星各自的通量与背景窗逐色中位数。
function frameNodeMeasures(node, correctedFrame, darkSub, width, height, hot) {
  const clip = correctedFrame.clip;
  const stars = node.stars.map(star => {
    const starPixels = windowPixels(star.star, width, height);
    const bgPixels = windowPixels(star.background, width, height);
    return measureStar(starPixels, bgPixels, darkSub, hot, clip);
  });
  return { stars };
}

function medianBackground(validStars) {
  const channels = [[], [], []];
  for (const star of validStars) for (let c = 0; c < 3; c++) channels[c].push(star.background[c]);
  return channels.map(values => median(values));
}

// 一个结点上的全部结果：有效星数不足两颗时整个结点无效。
function nodeEstimate(measures, referenceMeasures, exposure, referenceExposure, trust) {
  const count = measures.stars.length;
  const ratios = [];
  const validFlags = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const here = measures.stars[i], ref = referenceMeasures.stars[i];
    if (!here.valid || !ref.valid) continue;
    const ratio = (here.flux / exposure) / (ref.flux / referenceExposure);
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    ratios.push(ratio);
    validFlags[i] = 1;
  }
  const validStars = measures.stars.filter((_, i) => validFlags[i]);
  if (validStars.length < 2) return { valid: false, starCount: count, validCount: validStars.length };
  const typical = median(ratios);
  const upper = Math.max(...ratios);
  const inTrust = value => value >= trust.low && value <= trust.high;
  const estimate = {
    valid: true,
    starCount: count,
    validCount: validStars.length,
    typical,
    upper,
    background: medianBackground(validStars),
    ratios: ratios.slice(),
    trusted: inTrust(typical) && inTrust(upper)
  };
  return estimate;
}

export function defaultTrust() {
  return { low: 0.05, high: 1 };
}

// 建立逐帧、逐结点的透过率与背景估计，以及插值所需的格网结构。
export function calibrate(run, config) {
  if (!config || typeof config.referenceId !== 'string') throw Error('区域校正需要指定晴空参考曝光');
  const referenceIndex = run.corrected.findIndex(f => f.id === config.referenceId);
  if (referenceIndex < 0) throw Error('晴空参考曝光不在已载入帧中');
  if (!Array.isArray(config.nodes) || config.nodes.length < 4) throw Error('天区网格至少需要四个结点');
  const trust = { ...defaultTrust(), ...(config.trust ?? {}) };
  if (!(trust.low > 0) || !(trust.high >= trust.low)) throw Error('可信区间下界须为正且不大于上界');

  const nodes = config.nodes.map((node, n) => {
    if (![node.x, node.y].every(Number.isFinite)) throw Error('结点坐标必须是数值');
    if (!Array.isArray(node.stars) || node.stars.length < 2) throw Error(`结点 ${n} 至少要指定两颗校准星`);
    for (const star of node.stars) {
      if (!star.star || !star.background) throw Error(`结点 ${n} 的校准星缺少星窗或背景窗`);
    }
    return { ...node, index: n };
  });

  const reference = run.corrected[referenceIndex];
  const dark = run.dark;
  // 扣暗场但尚未按参考曝光时长归一的线性颜色，每帧只计算一次。
  const raw = run.corrected.map(corrected => ({
    order: corrected.order,
    clip: corrected.clip,
    darkSub: Float32Array.from(corrected.raw, (value, i) => Math.max(0, value - dark[i] * corrected.exposure))
  }));
  const referenceByNode = nodes.map(node => frameNodeMeasures(node, reference, raw[referenceIndex].darkSub, run.width, run.height, run.hot));
  const frames = run.corrected.map((corrected, frameIndex) => {
    const ownByNode = nodes.map(node => frameNodeMeasures(node, corrected, raw[frameIndex].darkSub, run.width, run.height, run.hot));
    const nodeResults = nodes.map((node, n) => frameIndex === referenceIndex
      ? referenceNode(ownByNode[n])
      : nodeEstimate(ownByNode[n], referenceByNode[n], corrected.exposure, reference.exposure, trust));
    return { order: corrected.order, id: corrected.id, exposure: corrected.exposure, nodes: nodeResults };
  });

  const grid = gridStructure(nodes, run.width, run.height);
  const referenceFrame = frames[referenceIndex];
  // 晴空参考背景：结点逐色中位数按同一套双线性权重插值到每个像素。
  const referenceBackground = interpolateReferenceBackground(grid, referenceFrame, run.width, run.height);

  return {
    referenceIndex,
    referenceExposure: reference.exposure,
    nodes: nodes.map(({ x, y, index }) => ({ x, y, index })),
    grid,
    frames,
    raw,
    referenceBackground,
    trust
  };
}

function interpolateReferenceBackground(grid, referenceFrame, width, height) {
  const values = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const corners = cellWeights(grid, x, y);
    const base = (y * width + x) * 3;
    if (!corners) continue;
    for (const corner of corners) {
      const node = referenceFrame.nodes[corner.node];
      if (!node.valid) continue;
      for (let c = 0; c < 3; c++) values[base + c] += node.background[c] * corner.w;
    }
  }
  return values;
}

// 晴空参考帧自身：透过率恒为 1，背景取其有效背景窗中位数。
function referenceNode(measures) {
  const validStars = measures.stars.filter(star => star.valid);
  if (validStars.length < 2) {
    return { valid: false, starCount: measures.stars.length, validCount: validStars.length };
  }
  return {
    valid: true,
    starCount: measures.stars.length,
    validCount: validStars.length,
    typical: 1,
    upper: 1,
    background: medianBackground(validStars),
    ratios: validStars.map(() => 1),
    trusted: true
  };
}
