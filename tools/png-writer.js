import { deflateSync } from 'node:zlib';
import { writeFile } from 'node:fs/promises';
import { encode } from '../stack/srgb.js';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

export function encodePng({ width, height, rgba }) {
  if (!(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray)) {
    throw new Error('PNG 编码需要 RGBA 字节数组');
  }
  if (rgba.length !== width * height * 4) throw new Error('RGBA 长度与画幅不符');
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

export async function writePng(file, image) {
  await writeFile(file, encodePng(image));
}

export function linearRgbToRgba(rgb, width, height, { alpha = 255 } = {}) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    rgba[p * 4] = encode(rgb[p * 3]);
    rgba[p * 4 + 1] = encode(rgb[p * 3 + 1]);
    rgba[p * 4 + 2] = encode(rgb[p * 3 + 2]);
    rgba[p * 4 + 3] = alpha;
  }
  return rgba;
}

export function sourceColorRgba(source, width, height, { alpha = 255 } = {}) {
  // Local copy of stack/provenance source colors so the CLI artifact does not
  // need a DOM.
  const color = index => index < 0
    ? [16, 20, 28]
    : [60 + index * 71 % 190, 70 + index * 91 % 175, 74 + index * 127 % 179];
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    const [r, g, b] = color(source[p] ?? -1);
    rgba[p * 4] = r;
    rgba[p * 4 + 1] = g;
    rgba[p * 4 + 2] = b;
    rgba[p * 4 + 3] = alpha;
  }
  return rgba;
}
