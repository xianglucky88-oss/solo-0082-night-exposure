import { plane } from './plane.js';
import { seconds } from './exposure.js';
export function frame(input, size, order) {
  if (typeof input.id !== 'string' || !input.id.trim()) throw Error('帧名称不能为空');
  return { id: input.id, order, exposure: seconds(input.exposure), raw: plane(input.rgba, size) };
}
