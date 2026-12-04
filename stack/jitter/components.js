// 亮点：残差高出背景噪声门限的像素，按 4 邻域聚成连通域。
// 暗场热点与饱和（截断）像素不充当亮点；只统计非热、非饱和的连通域。
export function labelComponents(cells, width, win, hot, clip, threshold) {
  const slot = new Map();
  cells.forEach((cell, index) => slot.set(cell.y * width + cell.x, index));
  const labels = new Int32Array(cells.length).fill(-1);
  const components = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const p = cell.y * width + cell.x;
    if (labels[i] !== -1 || cell.residual <= threshold || hot[p] || clip[p]) continue;
    const id = components.length;
    const stack = [i];
    labels[i] = id;
    const member = [];
    let mass = 0;
    while (stack.length) {
      const k = stack.pop();
      const cur = cells[k];
      member.push(cur);
      mass += cur.residual;
      for (const [nx, ny] of [[cur.x + 1, cur.y], [cur.x - 1, cur.y], [cur.x, cur.y + 1], [cur.x, cur.y - 1]]) {
        if (nx < win.x || ny < win.y || nx >= win.x + win.width || ny >= win.y + win.height) continue;
        const np = ny * width + nx;
        const ni = slot.get(np);
        if (ni === undefined) continue;
        if (labels[ni] === -1 && cells[ni].residual > threshold && !hot[np] && !clip[np]) {
          labels[ni] = id;
          stack.push(ni);
        }
      }
    }
    components.push({ pixels: member.length, mass, member });
  }
  return components;
}

// 原始裁切窗口：窗口内出现饱和像素即视为含原始裁切，不能冒充好证据。
export function hasRawClip(clip, width, win) {
  for (let y = win.y; y < win.y + win.height; y++) {
    for (let x = win.x; x < win.x + win.width; x++) {
      if (clip[y * width + x]) return true;
    }
  }
  return false;
}
