// 待查时间窗的等时分格：至多 256 格，掩星起止只允许落在格边界上。
export const MAX_CELLS = 256;

export function timeGrid(start, end, cellCount = MAX_CELLS) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw Error('待查时间窗须为有效且结束晚于开始的区间');
  const count = Number.isInteger(cellCount) ? cellCount : Math.round(cellCount);
  if (count < 1 || count > MAX_CELLS) throw Error(`时间格数须在 1–${MAX_CELLS} 之间`);
  const step = (end - start) / count;
  const boundaries = Array.from({ length: count + 1 }, (_, k) => start + k * step);
  // 修正浮点累加，使末端恰好等于 end。
  boundaries[count] = end;
  return { start, end, count, step, boundaries };
}

export function boundaryIndex(grid, time) {
  const { boundaries } = grid;
  for (let i = 0; i < boundaries.length; i++) if (Math.abs(boundaries[i] - time) <= 1e-9 * Math.max(1, Math.abs(time))) return i;
  return -1;
}

// 格 k 的时间区间 [boundaries[k], boundaries[k+1]]。
export function cellRange(grid, k) {
  return [grid.boundaries[k], grid.boundaries[k + 1]];
}
