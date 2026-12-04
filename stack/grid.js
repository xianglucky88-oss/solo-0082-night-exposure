// 规则矩形格网：结点按行列组织，相邻结点围成一个格，格内做双线性插值。
// 权重非负、和为一；落在格边上的点权重只由边上的两个结点决定。
export function gridStructure(nodes, width, height) {
  const xs = [...new Set(nodes.map(n => n.x))].sort((a, b) => a - b);
  const ys = [...new Set(nodes.map(n => n.y))].sort((a, b) => a - b);
  if (xs.length < 2 || ys.length < 2) throw Error('网格在横纵方向都至少需要两个结点');
  const at = new Map();
  for (const node of nodes) {
    const col = xs.indexOf(node.x), row = ys.indexOf(node.y);
    if (at.has(`${row}:${col}`)) throw Error('网格结点位置重复');
    at.set(`${row}:${col}`, node.index);
  }
  for (let row = 0; row < ys.length; row++) for (let col = 0; col < xs.length; col++) {
    if (!at.has(`${row}:${col}`)) throw Error('网格必须是完整的矩形结点阵列');
  }
  return { xs, ys, cols: xs.length, rows: ys.length, at, width, height };
}

function locate(grid, x, y) {
  const { xs, ys } = grid;
  if (x < xs[0] || x > xs[xs.length - 1] || y < ys[0] || y > ys[ys.length - 1]) return null;
  let col = 1;
  while (col < xs.length - 1 && x > xs[col]) col++;
  let row = 1;
  while (row < ys.length - 1 && y > ys[row]) row++;
  const tx = (x - xs[col - 1]) / (xs[col] - xs[col - 1]);
  const ty = (y - ys[row - 1]) / (ys[row] - ys[row - 1]);
  return { col, row, tx, ty };
}

// 四个角的双线性权重，全部非负且和为一；格边上自动只剩两个结点。
export function cellWeights(grid, x, y) {
  const place = locate(grid, x, y);
  if (!place) return null;
  const { col, row, tx, ty } = place;
  const corners = [
    { node: grid.at.get(`${row - 1}:${col - 1}`), w: (1 - tx) * (1 - ty) },
    { node: grid.at.get(`${row - 1}:${col}`), w: tx * (1 - ty) },
    { node: grid.at.get(`${row}:${col - 1}`), w: (1 - tx) * ty },
    { node: grid.at.get(`${row}:${col}`), w: tx * ty }
  ];
  return corners.filter(corner => corner.w > 1e-12);
}
