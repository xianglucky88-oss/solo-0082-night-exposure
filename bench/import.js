import { readImage } from './read-image.js';
import { MAX_FRAMES } from '../stack/limits.js';
import { seconds } from '../stack/exposure.js';
export async function importRun(lights, darks, lightTime, darkTime) {
  if (!lights.length || lights.length > MAX_FRAMES || darks.length > 8) throw Error('请选择 1–32 张曝光、至多 8 张暗场');
  seconds(lightTime);
  if (darks.length) seconds(darkTime);
  const shape = await readImage(lights[0]);
  async function load(files, exposure) {
    const items = [];
    for (const [index, file] of Array.from(files).entries()) {
      const photo = file === lights[0] ? shape : await readImage(file);
      if (photo.width !== shape.width || photo.height !== shape.height) throw Error(`图像 ${file.name} 的分辨率不同`);
      items.push({ id: `${index + 1} · ${file.name}`, rgba: photo.rgba, exposure });
    }
    return items;
  }
  return { width: shape.width, height: shape.height, reference: lightTime, frames: await load(lights, lightTime), dark: await load(darks, darkTime) };
}
