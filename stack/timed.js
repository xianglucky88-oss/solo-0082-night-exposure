import { selection } from './selection.js';
import { luminance } from './luminance.js';
import { bandPlan, overlap } from './bands.js';
function popcount(mask) {
  let count = 0;
  while (mask) { mask &= mask - 1; count++; }
  return count;
}
// 时标成片：每像素把带时刻的曝光分入色带。先让有真实来源的色带尽量多，
// 再让所用曝光的折算亮度（校正后线性亮度 × 色带占原曝光全时长的比例）总和最大。
export function composeTimed(run, settings) {
  const plan = bandPlan(settings.timed?.plan);
  const verdict = selection(run, settings);
  const kept = run.corrected.filter((_, index) => verdict[index].included);
  if (!kept.length) return { status: 'empty', mode: 'timed', verdict, plan };
  const opens = settings.timed.opens;
  const timed = [];
  for (const frame of kept) {
    const open = opens?.get(frame.id);
    if (!Number.isFinite(open)) continue; // 缺拍摄时刻的片不参与时标成片
    const close = open + frame.exposure;
    const slices = [];
    plan.bands.forEach((band, index) => {
      const seconds = overlap(open, close, band);
      if (seconds > 0) slices.push({ band: index, overlap: seconds, fraction: seconds / frame.exposure });
    });
    if (slices.length) timed.push({ frame, slices });
  }
  const bandCount = plan.bands.length, masks = 1 << bandCount;
  const rgb = new Float32Array(run.size * 3);
  const assignFrame = new Int16Array(run.size * bandCount).fill(-1);
  const assignOverlap = new Float32Array(run.size * bandCount);
  const assignBrightness = new Float32Array(run.size * bandCount);
  const candidates = new Uint8Array(run.size);
  for (let p = 0; p < run.size; p++) {
    if (run.hot[p]) continue;
    const entries = [];
    for (const { frame, slices } of timed) {
      if (frame.clip[p]) continue; // 保留帧里的饱和像素仍不能参选
      const light = luminance(frame.rgb, p * 3);
      entries.push({ order: frame.order, weights: slices.map(slice => ({ ...slice, weight: light * slice.fraction })) });
    }
    candidates[p] = entries.length;
    if (!entries.length) continue;
    // 每像素每色带最多取一张片，同一张片在该像素最多归入一个色带。
    // 对色带子集做动态规划；并列时保留先入的帧与色带，保证同一输入结果确定。
    let dp = new Float64Array(masks).fill(-Infinity), choice = new Int32Array(masks).fill(-1);
    dp[0] = 0;
    const nodes = [];
    for (const entry of entries) {
      const next = Float64Array.from(dp), nextChoice = Int32Array.from(choice);
      for (let mask = 0; mask < masks; mask++) {
        if (dp[mask] === -Infinity) continue;
        for (const slice of entry.weights) {
          const bit = 1 << slice.band;
          if (mask & bit) continue;
          const target = mask | bit, value = dp[mask] + slice.weight;
          if (value > next[target]) {
            next[target] = value;
            nodes.push({ entry, slice, prev: choice[mask] });
            nextChoice[target] = nodes.length - 1;
          }
        }
      }
      dp = next; choice = nextChoice;
    }
    let best = 0, covered = 0;
    for (let mask = 1; mask < masks; mask++) {
      if (dp[mask] === -Infinity) continue; // 跳过无法覆盖的色带组合
      const count = popcount(mask);
      if (count > covered || (count === covered && dp[mask] > dp[best])) { best = mask; covered = count; }
    }
    for (let node = choice[best]; node >= 0; node = nodes[node].prev) {
      const { entry, slice } = nodes[node];
      const slot = p * bandCount + slice.band;
      assignFrame[slot] = entry.order;
      assignOverlap[slot] = slice.overlap;
      assignBrightness[slot] = slice.weight;
      const color = plan.bands[slice.band].color;
      for (let c = 0; c < 3; c++) rgb[p * 3 + c] += slice.weight * color[c];
    }
  }
  return { status: 'ready', mode: 'timed', rgb, verdict, plan, assignFrame, assignOverlap, assignBrightness, candidates };
}
