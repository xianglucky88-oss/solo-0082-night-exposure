// 交叉点逐通道的非负分配规则（可复算、确定性）。
// 记实际去背景值 S、两路经定标的预测 a=k1*r1、b=k2*r2。
//   1) 两参考在该色都没有信号（a+b=0）：两路都不领，整色留给原片底图。
//   2) 预测与实际相符（残差为零或在容差内）：各取预测。
//   3) 有残差，且预测总量不超过实际（欠预测，S >= a+b）：
//      按预测比例把实际值整分：x=S*a/(a+b)，y=S*b/(a+b)，残差随各自份额带走。
//   4) 预测总量超过实际（过预测）：按预测比例在实际值上限内配给：
//      x=S*a/(a+b)，y=S*b/(a+b)，两路均不超过实际，过预测部分不凭空增亮。
// 情形 3、4 在数学上同为按 a:b 比例分摊 S，因此统一为一条规则：
//      x = S * a/(a+b)，y = S * b/(a+b)
// 性质：非负；零参照的轨不领该通道（r=0 ⇒ 份额 0）；
//       x+y 恒等于 S（S>0 时），不会凭空增亮；S=0 时两路皆 0。
export const RESIDUAL_TOLERANCE = 1e-9;

export function allocateChannel(s, a, b) {
  const predicted = a + b;
  if (!(predicted > 0)) return { a: 0, b: 0, base: s, residual: 0 };
  if (Math.abs(s - predicted) <= RESIDUAL_TOLERANCE) {
    return { a, b, base: 0, residual: 0 };
  }
  const x = s * a / predicted;
  const y = s * b / predicted;
  return { a: x, b: y, base: 0, residual: s - predicted };
}
