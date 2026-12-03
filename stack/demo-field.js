const stars = [[-.55,.04,185], [.43,-.23,223], [.15,.28,181], [-.31,-.3,213], [.64,.16,165], [-.10,-.41,201], [.47,.38,157], [-.69,-.15,131]];
export function field(x, y, width, height, t) {
  const u = (x - width * 0.54) / (width / 2), v = (y - height * 0.34) / (height / 2);
  const angle = t * 0.13;
  const qx = Math.cos(angle) * u + Math.sin(angle) * v, qy = -Math.sin(angle) * u + Math.cos(angle) * v;
  let intensity = 0;
  for (const [sx, sy, amplitude] of stars) intensity += amplitude * Math.exp(-((qx - sx) ** 2 + (qy - sy) ** 2) / 0.00012);
  return intensity;
}
