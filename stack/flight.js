// 飞机闪灯链式排查:锚点、候选、曝光中点时差、候选链与确认擦除。
const MAX_MARKS = 64, MAX_CHAINS = 5000, MAX_RADIUS = 20;

export function midpoint(frame) {
  return frame.start + frame.exposure / 2;
}

function readLimits(limits) {
  const { minSpeed, maxSpeed, maxTurn } = limits ?? {};
  if (![minSpeed, maxSpeed, maxTurn].every(Number.isFinite) || minSpeed < 0 || maxSpeed < minSpeed || maxTurn <= 0 || maxTurn > 180)
    throw Error('速度范围或转向上限无效');
  return { minSpeed, maxSpeed, maxTurn };
}

function readMarks(run, markList) {
  if (!Array.isArray(markList)) throw Error('缺少飞机标记');
  if (markList.length > MAX_MARKS) throw Error('飞机标记过多');
  const frames = new Map(run.corrected.map(frame => [frame.id, frame]));
  const marks = markList.map(mark => {
    const frame = frames.get(mark.frame);
    if (!frame) throw Error(`标记 ${mark.id} 指向未知曝光`);
    if (!Number.isFinite(mark.x) || !Number.isFinite(mark.y) || mark.x < 0 || mark.x >= run.width || mark.y < 0 || mark.y >= run.height)
      throw Error(`标记 ${mark.id} 的中心超出画幅`);
    if (!Number.isFinite(mark.radius) || mark.radius <= 0 || mark.radius > MAX_RADIUS) throw Error(`标记 ${mark.id} 的半径须为 0–${MAX_RADIUS} 像素`);
    if (mark.role !== 'anchor' && mark.role !== 'candidate') throw Error(`标记 ${mark.id} 的角色须为锚点或候选`);
    return { ...mark, order: frame.order, t: midpoint(frame) };
  });
  const anchors = marks.filter(mark => mark.role === 'anchor').sort((a, b) => a.order - b.order);
  if (anchors.length !== 2) throw Error('需要在两张已标时段的曝光上各设一个锚点');
  if (anchors[0].order === anchors[1].order) throw Error('两个锚点不能在同一帧');
  return { marks, anchors };
}

// 速度只在实际相邻候选的曝光中点时差内判断;相邻命中之间允许略过一张曝光。
function leg(a, b, limits) {
  const gap = b.order - a.order;
  if (gap < 1 || gap > 2) return null;
  const dt = b.t - a.t;
  if (dt <= 0) return null;
  const speed = Math.hypot(b.x - a.x, b.y - a.y) / dt;
  return speed < limits.minSpeed || speed > limits.maxSpeed ? null : { dt, speed };
}

// 转向按连续两段的夹角判断。
function turn(a, b, c) {
  const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
  return Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180 / Math.PI;
}

export function chains(run, markList, limitsInput) {
  const limits = readLimits(limitsInput);
  const { marks, anchors } = readMarks(run, markList);
  const [head, tail] = anchors;
  const found = [];
  const walk = (path, segments, turns) => {
    if (found.length > MAX_CHAINS) throw Error('候选链过多,请减少标记');
    const last = path[path.length - 1];
    if (last === tail) {
      found.push({
        key: path.map(mark => mark.id).join('>'),
        nodes: path.map(({ id, frame, order, x, y, radius, role }) => ({ id, frame, order, x, y, radius, role })),
        hits: path.length,
        segments: [...segments],
        turns: [...turns],
      });
      return;
    }
    for (const next of marks) {
      if (path.includes(next)) continue;
      const segment = leg(last, next, limits);
      if (!segment) continue;
      if (path.length >= 2) {
        const angle = turn(path[path.length - 2], last, next);
        if (angle > limits.maxTurn) continue;
        walk([...path, next], [...segments, { from: last.id, to: next.id, dt: segment.dt, speed: segment.speed }], [...turns, { at: last.id, angle }]);
      } else {
        walk([...path, next], [...segments, { from: last.id, to: next.id, dt: segment.dt, speed: segment.speed }], turns);
      }
    }
  };
  walk([head], [], []);
  // 优先取实际接上最多张曝光的链;并列的一律保留待确认,确认前不擦除任何一条。
  found.sort((a, b) => b.hits - a.hits);
  const top = found.length ? found[0].hits : 0;
  for (const chain of found) chain.pending = chain.hits === top;
  return { chains: found };
}

// 标记中心周围要排除的像素范围(圆盘)。
export function disc(run, mark) {
  const pixels = [];
  const x0 = Math.max(0, Math.floor(mark.x - mark.radius)), x1 = Math.min(run.width - 1, Math.ceil(mark.x + mark.radius));
  const y0 = Math.max(0, Math.floor(mark.y - mark.radius)), y1 = Math.min(run.height - 1, Math.ceil(mark.y + mark.radius));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if ((x - mark.x) ** 2 + (y - mark.y) ** 2 <= mark.radius ** 2) pixels.push(y * run.width + x);
  return pixels;
}

// 确认链的各帧对应像素排出竞争;交叉处只在被确认的原帧扣除,另一时刻的星保留。
export function strikeMap(run, confirmed) {
  const map = new Map();
  for (const chain of confirmed)
    for (const node of chain.nodes) {
      let set = map.get(node.order);
      if (!set) map.set(node.order, set = new Set());
      for (const pixel of disc(run, node)) set.add(pixel);
    }
  return map;
}
