// 带时刻轨迹折线与双线性分光模型。
//
// 坐标约定：像素 (px, py) 的中心位于连续像素坐标 (px, py)，
// 数组下标 p = py * width + px。星像中心沿折线段匀速移动；
// 每一时刻的光量按双线性权重分给包围它的四个相邻像素中心，
// 落在画幅外的角点份额直接丢弃（本模块只对帧内像素求权重）。

// 点 (x, y) 对像素 (px, py) 的双线性权重；不是四个相邻角点之一时为 0。
export function bilinearWeight(px, py, x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  if (px === x0 && py === y0) return (1 - fx) * (1 - fy);
  if (px === x0 + 1 && py === y0) return fx * (1 - fy);
  if (px === x0 && py === y0 + 1) return (1 - fx) * fy;
  if (px === x0 + 1 && py === y0 + 1) return fx * fy;
  return 0;
}

function interpVertex(track, t) {
  if (t <= track[0].t) return { x: track[0].x, y: track[0].y };
  const last = track[track.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i], b = track[i + 1];
    if (t >= a.t && t <= b.t) {
      const u = (t - a.t) / (b.t - a.t);
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }
  }
  return { x: last.x, y: last.y };
}

export function positionAt(track, t) {
  return interpVertex(track, t);
}

// 把每条折线段在 x/y 越过整数像素边界的时刻切开。
// 切分后每个子片内，星心所在的整数格 (X0,Y0) 固定，
// 任一固定像素的双线性权重都是时间的二次函数，可精确积分。
export function buildPieces(track) {
  if (!Array.isArray(track) || track.length < 2) throw Error('轨迹折线至少需要两个带时刻的顶点');
  for (const v of track) {
    if (![v.t, v.x, v.y].every(Number.isFinite)) throw Error('轨迹顶点的时刻与坐标必须是有限数');
  }
  for (let i = 1; i < track.length; i++) {
    if (track[i].t <= track[i - 1].t) throw Error('轨迹顶点时刻必须严格递增');
  }
  const pieces = [];
  for (let seg = 0; seg < track.length - 1; seg++) {
    const a = track[seg], b = track[seg + 1];
    const dt = b.t - a.t;
    const cuts = [a.t, b.t];
    const addCrossings = (va, vb) => {
      if (va === vb) return;
      const lo = Math.min(va, vb), hi = Math.max(va, vb);
      const first = Math.ceil(lo - 1e-10);
      const lastInt = Math.floor(hi + 1e-10);
      for (let n = first; n <= lastInt; n++) {
        if (n > lo + 1e-10 && n < hi - 1e-10) cuts.push(a.t + ((n - va) / (vb - va)) * dt);
      }
    };
    addCrossings(a.x, b.x);
    addCrossings(a.y, b.y);
    cuts.sort((u, v) => u - v);
    const unique = [];
    for (const t of cuts) {
      if (!unique.length || Math.abs(t - unique[unique.length - 1]) > 1e-9) unique.push(t);
    }
    const vx = (b.x - a.x) / dt;
    const vy = (b.y - a.y) / dt;
    for (let i = 0; i < unique.length - 1; i++) {
      const t0 = unique[i], t1 = unique[i + 1];
      if (t1 - t0 <= 1e-12) continue;
      const at = interpVertex([{ t: a.t, x: a.x, y: a.y }, { t: b.t, x: b.x, y: b.y }], t0);
      const mid = interpVertex([{ t: a.t, x: a.x, y: a.y }, { t: b.t, x: b.x, y: b.y }], (t0 + t1) / 2);
      pieces.push({ t0, t1, x0: at.x, y0: at.y, vx, vy, X0: Math.floor(mid.x), Y0: Math.floor(mid.y) });
    }
  }
  return pieces;
}

// 权重 w(s)（s 为相对子片起点的秒数）= c0 + c1*s + c2*s^2。
function weightPolynomial(piece, px, py) {
  const { x0, y0, vx, vy, X0, Y0 } = piece;
  const fx0 = x0 - X0;
  const fy0 = y0 - Y0;
  let fa; // fx 的一次式 [a0, a1]
  let fb; // fy 的一次式
  let p = null; // 角点权重 = 两个一次式之积
  if (px === X0 && py === Y0) {
    fa = [1 - fx0, -vx]; fb = [1 - fy0, -vy]; p = [fa, fb];
  } else if (px === X0 + 1 && py === Y0) {
    fa = [fx0, vx]; fb = [1 - fy0, -vy]; p = [fa, fb];
  } else if (px === X0 && py === Y0 + 1) {
    fa = [1 - fx0, -vx]; fb = [fy0, vy]; p = [fa, fb];
  } else if (px === X0 + 1 && py === Y0 + 1) {
    fa = [fx0, vx]; fb = [fy0, vy]; p = [fa, fb];
  }
  if (!p) return null;
  const [a, b] = p;
  return [a[0] * b[0], a[0] * b[1] + a[1] * b[0], a[1] * b[1]];
}

function antiderivative(c, s) {
  return c[0] * s + (c[1] * s * s) / 2 + (c[2] * s * s * s) / 3;
}

// 像素 (px,py) 在时间区间 [lo, hi] 内收到的双线性权重时间积分（秒）。
export function weightedTime(pieces, px, py, lo, hi) {
  if (!(hi > lo)) return 0;
  let total = 0;
  for (const piece of pieces) {
    const t0 = Math.max(lo, piece.t0);
    const t1 = Math.min(hi, piece.t1);
    if (t1 <= t0) continue;
    const c = weightPolynomial(piece, px, py);
    if (!c) continue;
    total += antiderivative(c, t1 - piece.t0) - antiderivative(c, t0 - piece.t0);
  }
  return Math.max(0, total);
}

// 对一组像素预计算：每个格内的权重时间积分 cell[k]，以及整段曝光的 kfull。
export function pixelKernels(pieces, pixels, grid, open, close) {
  return pixels.map(({ x, y }) => {
    const cell = new Array(grid.count).fill(0);
    for (let k = 0; k < grid.count; k++) {
      cell[k] = weightedTime(pieces, x, y, grid.boundaries[k], grid.boundaries[k + 1]);
    }
    const kfull = weightedTime(pieces, x, y, open, close);
    const prefix = new Array(grid.count + 1).fill(0);
    for (let k = 0; k < grid.count; k++) prefix[k + 1] = prefix[k] + cell[k];
    return { cell, prefix, kfull };
  });
}

// 数值积分交叉校验用：细中点采样求权重时间积分。
export function sampledWeightedTime(track, px, py, lo, hi, step = 0.02) {
  if (!(hi > lo)) return 0;
  let sum = 0;
  const n = Math.max(1, Math.ceil((hi - lo) / step));
  const h = (hi - lo) / n;
  for (let i = 0; i < n; i++) {
    const t = lo + (i + 0.5) * h;
    const { x, y } = positionAt(track, t);
    sum += bilinearWeight(px, py, x, y) * h;
  }
  return sum;
}
