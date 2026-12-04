const CATEGORY = { reference: '参考窗', recheck: '复测窗', quality: '天空质检区' };

function rectangle(raw, label, width, height) {
  if (!raw || typeof raw !== 'object') throw Error(`${label} 配置缺失`);
  const { x, y, width: w, height: h, minPixels } = raw;
  if (![x, y, w, h].every(Number.isInteger)) throw Error(`${label} 的坐标和尺寸须为整数`);
  if (w < 1 || h < 1) throw Error(`${label} 的宽高须为正整数`);
  if (x < 0 || y < 0 || x + w > width || y + h > height) throw Error(`${label} 超出画幅范围`);
  if (!Number.isInteger(minPixels) || minPixels < 1) throw Error(`${label} 的最低有效像素数须为正整数`);
  return { id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : label, x, y, width: w, height: h, minPixels, area: w * h, center: [x + (w - 1) / 2, y + (h - 1) / 2] };
}

function tolerance(raw, label) {
  const list = Array.isArray(raw) ? raw : [raw, raw, raw];
  if (list.length !== 3 || !list.every(value => Number.isFinite(value) && value >= 0)) throw Error(`${label} 的允许误差须为非负数或三通道非负数`);
  return list.slice();
}

function withTolerance(raw, label, width, height) {
  const window = rectangle(raw, label, width, height);
  return { ...window, tolerance: tolerance(raw.tolerance, label) };
}

function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function cross(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

export function windowSpec(raw, width, height) {
  if (!raw || typeof raw !== 'object') throw Error('背景校平配置缺失');
  if (!Array.isArray(raw.reference) || raw.reference.length < 3) throw Error('背景校平至少需要 3 个参考窗');
  if (!Array.isArray(raw.recheck) || raw.recheck.length < 1) throw Error('背景校平至少需要 1 个独立复测窗');
  if (!raw.quality) throw Error('背景校平需要独立天空质检区');
  const reference = raw.reference.map((entry, index) => withTolerance(entry, `${CATEGORY.reference} ${index + 1}`, width, height));
  const recheck = raw.recheck.map((entry, index) => withTolerance(entry, `${CATEGORY.recheck} ${index + 1}`, width, height));
  const quality = rectangle(raw.quality, CATEGORY.quality, width, height);
  const all = [...reference, ...recheck, quality];
  if (new Set(all.map(entry => entry.id)).size !== all.length) throw Error('背景窗名称须唯一');
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    if (overlaps(all[i], all[j])) throw Error(`背景窗不能重叠：${all[i].id} 与 ${all[j].id}`);
  }
  const centers = reference.map(entry => entry.center);
  let nonCollinear = false;
  for (let i = 0; i < centers.length && !nonCollinear; i++) for (let j = i + 1; j < centers.length && !nonCollinear; j++) for (let k = j + 1; k < centers.length && !nonCollinear; k++) {
    if (cross(centers[i], centers[j], centers[k]) !== 0) nonCollinear = true;
  }
  if (!nonCollinear) throw Error('参考窗中心至少要有三个不共线');
  return { reference, recheck, quality };
}
