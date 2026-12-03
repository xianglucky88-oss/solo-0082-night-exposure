import { layout } from '../stack/layout.js';
export async function readImage(file) {
  if (file.size > 4 * 1024 * 1024) throw Error('单张图像不得超过 4 MiB');
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw Error(`无法读取图像 ${file.name}`); }
  try {
    const { width, height } = layout(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    return { width, height, rgba: context.getImageData(0, 0, width, height).data };
  } finally { bitmap.close(); }
}
