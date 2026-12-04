// 每条轨在自己的单轨定标窗内，针对长曝原片中未饱和、未遮掉、参考色有效的像素，
// 拟合一个非负比例 k，使逐像素逐通道平方色差总和最小：
//   最小化 Σ_p Σ_c (signalMain_pc - k * signalRef_pc)^2
// 参考色有效：该点被参考覆盖、未排除、未饱和，且参考三通道读数有限。
// 仅采用参考上存在非零信号的点；没有可拟合的非零参考时返回 null（上层拒绝交付）。
export function fitScale(mainSignal, reference, refSignal, windowMask) {
  let numerator = 0;
  let denominator = 0;
  let usable = 0;
  for (let p = 0; p < windowMask.length; p++) {
    if (!windowMask[p]) continue;
    if (reference.excluded[p] || reference.clip[p]) continue;
    if (reference.coverage && !reference.coverage[p]) continue;
    let refEnergy = 0;
    for (let c = 0; c < 3; c++) refEnergy += refSignal[p * 3 + c] ** 2;
    if (!(refEnergy > 0)) continue;
    usable++;
    for (let c = 0; c < 3; c++) {
      numerator += mainSignal[p * 3 + c] * refSignal[p * 3 + c];
      denominator += refSignal[p * 3 + c] ** 2;
    }
  }
  if (usable === 0 || !(denominator > 0)) return null;
  // 一维非负最小二乘：解析解截断到非负。
  return Math.max(0, numerator / denominator);
}
