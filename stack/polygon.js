// 二维凸多边形工具：标定参数平面为 [读出值 b, 每秒暗电流 d]，
// 每条暗场证据对应两条半平面，b、d 的非负约束也是半平面。
const EPS = 1e-12;
// 用半平面 n·p >= c 裁剪凸多边形（Sutherland–Hodgman）。
export function clipPolygon(polygon, nx, ny, c) {
  if (!polygon.length) return polygon;
  const out = [];
  const inside = p => nx * p[0] + ny * p[1] >= c - EPS;
  for (let i = 0; i < polygon.length; i++) {
    const s = polygon[i], e = polygon[(i + 1) % polygon.length];
    const sin = inside(s), ein = inside(e);
    if (sin && ein) {
      out.push(e);
    } else if (sin || ein) {
      const denom = nx * (e[0] - s[0]) + ny * (e[1] - s[1]);
      if (Math.abs(denom) < EPS) {
        if (ein) out.push(e);
        continue;
      }
      const t = (c - (nx * s[0] + ny * s[1])) / denom;
      const q = [s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])];
      if (sin) out.push(q);
      else {
        out.push(q);
        out.push(e);
      }
    }
  }
  return out;
}
// 凸多边形包含判定：各边叉积方向一致即在内。
export function containsPoint(polygon, point) {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const s = polygon[i], e = polygon[(i + 1) % polygon.length];
    const cross = (e[0] - s[0]) * (point[1] - s[1]) - (e[1] - s[1]) * (point[0] - s[0]);
    if (Math.abs(cross) < EPS) continue;
    const cs = cross > 0 ? 1 : -1;
    if (sign === 0) sign = cs;
    else if (cs !== sign) return false;
  }
  return true;
}
// 多边形上离 point 最近的点；距离相同时取 d 较小、再取 b 较小，保证可复算。
export function nearestPoint(polygon, point) {
  let best = null, bestDistance = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const s = polygon[i], e = polygon[(i + 1) % polygon.length];
    const vx = e[0] - s[0], vy = e[1] - s[1];
    const length2 = vx * vx + vy * vy;
    const t = length2 < EPS ? 0 : Math.min(1, Math.max(0, ((point[0] - s[0]) * vx + (point[1] - s[1]) * vy) / length2));
    const q = [s[0] + t * vx, s[1] + t * vy];
    const distance = (q[0] - point[0]) ** 2 + (q[1] - point[1]) ** 2;
    if (distance < bestDistance - EPS || (Math.abs(distance - bestDistance) <= EPS && (q[1] < best[1] - EPS || (Math.abs(q[1] - best[1]) <= EPS && q[0] < best[0] - EPS)))) {
      best = q;
      bestDistance = distance;
    }
  }
  return best;
}
// 非约束最小二乘拟合 b + d·t = y，仅依赖暗场证据，与亮片读数无关。
export function leastSquares(evidence) {
  const n = evidence.length;
  let meanT = 0, meanY = 0;
  for (const e of evidence) {
    meanT += e.t;
    meanY += e.y;
  }
  meanT /= n;
  meanY /= n;
  let spread = 0, cross = 0;
  for (const e of evidence) {
    const dt = e.t - meanT, dy = e.y - meanY;
    spread += dt * dt;
    cross += dt * dy;
  }
  if (spread <= EPS) return [meanY, 0];
  const d = cross / spread;
  return [meanY - d * meanT, d];
}
export function polygonExtremes(polygon) {
  let bLo = Infinity, bHi = -Infinity, dLo = Infinity, dHi = -Infinity;
  for (const [b, d] of polygon) {
    bLo = Math.min(bLo, b); bHi = Math.max(bHi, b);
    dLo = Math.min(dLo, d); dHi = Math.max(dHi, d);
  }
  return { bLo, bHi, dLo, dHi };
}
