// 局部抖动筛选：窗口几何与投影。坐标均为整数像素坐标，方向向量会归一化。

export function normalize(dx, dy) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw Error('拖线方向必须是数值');
  const norm = Math.hypot(dx, dy);
  if (!(norm > 0)) throw Error('拖线方向不能为零向量');
  return [dx / norm, dy / norm];
}

export function integer(value, label) {
  if (!Number.isInteger(value)) throw Error(`${label} 必须是整数`);
  return value;
}

export function finite(value, label, { positive = false } = {}) {
  if (!Number.isFinite(value) || (positive && value <= 0)) throw Error(`${label} 必须${positive ? '为正数' : '是有限数值'}`);
  return value;
}

// 沿预计拖线方向（s）与垂直方向（t）的投影，原点为窗口中心。
export function project(x, y, centerX, centerY, ux, uy) {
  const ox = x + 0.5 - centerX;
  const oy = y + 0.5 - centerY;
  return { s: ox * ux + oy * uy, t: -ox * uy + oy * ux };
}

export function rectContains(rect, x, y) {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
}

export function rectsOverlap(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
