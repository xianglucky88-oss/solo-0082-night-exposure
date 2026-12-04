// 局部抖动点查：按帧、区域、窗口逐级取诊断结果，复核实际测量与判定原因。
export function inspectJitter(run, frameId, regionId = null, windowId = null) {
  const regions = run.jitterDiagnostics?.get(frameId);
  if (!regions) return null;
  const region = regions.find(item => item.id === regionId);
  if (!region) return { frame: frameId, regions: regions.map(({ id, excluded, reason, usableCount }) => ({ id, excluded, reason, usableCount })) };
  if (!windowId) return region;
  const win = region.windows.find(item => item.id === windowId);
  if (!win) throw Error(`区域 ${regionId} 内找不到窗口 ${windowId}`);
  return win;
}
