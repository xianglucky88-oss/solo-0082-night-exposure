import { plane } from './plane.js';
import { seconds } from './exposure.js';
export function frame(input, size, order) {
  if (typeof input.id !== 'string' || !input.id.trim()) throw Error('帧名称不能为空');
  const start = input.start ?? null;
  if (start !== null && (!Number.isFinite(start) || start < 0)) throw Error('帧起始时刻须为非负秒数');
  return { id: input.id, order, exposure: seconds(input.exposure), start, raw: plane(input.rgba, size) };
}
