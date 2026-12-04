import { basisAt, REASON_LABEL } from './correct.js';
export function inspect(run, result, x, y) {
  if (result.status !== 'ready' || ![x, y].every(Number.isInteger) || x < 0 || x >= run.width || y < 0 || y >= run.height) throw Error('该像素无可检查的合成结果');
  const p = y * run.width + x;
  const winnerOrder = result.source[p];
  const winner = winnerOrder >= 0 ? run.corrected[winnerOrder] : null;
  const included = run.corrected.filter((frame, index) => result.verdict[index].included);
  const clipped = included.filter(frame => frame.clip[p]).map(frame => frame.id);
  const report = {
    x, y,
    source: winner?.id ?? null,
    contributors: result.coverage[p],
    hot: Boolean(run.hot[p]),
    clipped
  };
  if (run.mode !== 'temperature') return report;
  // 逐张照片在该像素的资格与（获胜照片的）实际扣暗量、标定依据。
  report.temperature = true;
  report.frames = run.corrected.map(frame => {
    const row = { id: frame.id, temperature: frame.temperature, exposure: frame.exposure, included: Boolean(result.verdict[frame.order].included) };
    row.clipped = Boolean(frame.clip[p]);
    row.eligible = Boolean(frame.eligible[p]);
    row.reason = frame.reason[p] ? REASON_LABEL[frame.reason[p]] : null;
    if (winner && frame.order === winner.order) {
      const colors = [];
      for (let c = 0; c < 3; c++) {
        const index = p * 3 + c;
        colors.push({
          color: c,
          raw: frame.raw[index],
          subtracted: frame.subtracted[index],
          corrected: frame.rgb[index]
        });
      }
      const basis = basisAt(frame, run.calibration, p);
      row.subtraction = colors;
      row.basis = basis ? describeBasis(basis) : null;
    }
    return row;
  });
  return report;
}
function describeBasis(basis) {
  return {
    exposureSeconds: basis.exposure,
    readoutError: basis.error,
    bracket: basis.bracket.exact
      ? { exact: basis.bracket.low.temperature }
      : { low: basis.bracket.low.temperature, high: basis.bracket.high.temperature, weight: Number(basis.weight.toFixed(6)) },
    channels: basis.channels.map(entry => {
      if (!entry.fit) {
        return { color: entry.color, invalid: { low: entry.lowInvalid ? REASON_LABEL[entry.lowInvalid] : null, high: entry.highInvalid ? REASON_LABEL[entry.highInvalid] : null } };
      }
      const { bias, rate, bLo, bHi, dLo, dHi } = entry.fit;
      return {
        color: entry.color,
        params: { bias, darkRatePerSecond: rate },
        feasible: { bias: [bLo, bHi], darkRatePerSecond: [dLo, dHi] },
        guaranteedBelow009: dHi <= 0.009,
        darkAtThisExposure: bias + rate * basis.exposure
      };
    })
  };
}
