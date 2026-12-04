import { plane } from './plane.js';
import { seconds } from './exposure.js';
import { temperatureCelsius } from './temperature.js';
export function frame(input, size, order, withTemperature) {
  if (typeof input.id !== 'string' || !input.id.trim()) throw Error('帧名称不能为空');
  const base = { id: input.id, order, exposure: seconds(input.exposure), raw: plane(input.rgba, size) };
  if (withTemperature) base.temperature = temperatureCelsius(input.temperature);
  return base;
}
