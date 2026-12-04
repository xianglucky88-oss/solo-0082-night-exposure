import { readImage } from './read-image.js';
import { MAX_FRAMES } from '../stack/limits.js';
import { seconds } from '../stack/exposure.js';
import { temperatureCelsius, readoutError } from '../stack/temperature.js';

// metadata 为空数组时沿用原方式：整组统一秒数、无温度。
// 温度模式下为每张文件提供 { exposure, temperature }，暗场再带统一读数误差。
export async function importRun(lights, darks, lightTime, darkTime, metadata = null) {
  if (!lights.length || lights.length > MAX_FRAMES || darks.length > 8) throw Error('请选择 1–32 张曝光、至多 8 张暗场');
  seconds(lightTime);
  if (darks.length) seconds(darkTime);
  const temperatureMode = Boolean(metadata);
  if (temperatureMode) readoutError(metadata.error);
  const shape = await readImage(lights[0]);
  async function load(files, fallbackExposure, kind) {
    const items = [];
    for (const [index, file] of Array.from(files).entries()) {
      const photo = file === lights[0] ? shape : await readImage(file);
      if (photo.width !== shape.width || photo.height !== shape.height) throw Error(`图像 ${file.name} 的分辨率不同`);
      const entry = { id: `${index + 1} · ${file.name}`, rgba: photo.rgba };
      const meta = temperatureMode ? metadata[kind][index] : null;
      entry.exposure = meta ? seconds(meta.exposure) : fallbackExposure;
      if (temperatureMode) entry.temperature = temperatureCelsius(meta.temperature);
      items.push(entry);
    }
    return items;
  }
  const input = {
    width: shape.width, height: shape.height, reference: lightTime,
    frames: await load(lights, lightTime, 'lights'),
    dark: await load(darks, darkTime, 'darks')
  };
  if (temperatureMode) input.calibration = { error: metadata.error };
  return input;
}
