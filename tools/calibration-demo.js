import { createRun } from '../stack/run.js';
import { WIDTH, HEIGHT, nodeWindows, lightFrame, darkFrame, setTestPixel } from '../test/fixture.js';

// 与自动化测试同一组合成夹具：不同秒数、逐结点透过率、三颗校准星。
export function calibrationSample() {
  const frames = [
    lightFrame('晴空', 4, [1, 1, 1, 1], 1),
    lightFrame('薄云 A', 8, [0.5, 0.5, 0.5, 0.5], 1, [],
      [[0.8, 1, 1.2], [0.8, 1, 1.2], [0.8, 1, 1.2], [0.8, 1, 1.2]]),
    lightFrame('薄云 B', 12, [0.34, 0.34, 0.34, 0.34], 1, [],
      [[0.941, 1, 1.059], [0.941, 1, 1.059], [0.941, 1, 1.059], [0.941, 1, 1.059]])
  ];
  const probe = { x: 23, y: 15 };
  // 两张待选帧在探针像素给相同的扣背景信号。
  setTestPixel(frames, probe.x, probe.y, [undefined, 0.3, 0.3]);
  const darks = [1, 2, 3].map(i => darkFrame(`暗场 ${i}`, 4));
  const run = createRun({ width: WIDTH, height: HEIGHT, reference: 4, frames, dark: darks });
  const config = { referenceId: '晴空', nodes: nodeWindows(), trust: { low: 0.1, high: 1.05 } };
  return { run, config, probe };
}
