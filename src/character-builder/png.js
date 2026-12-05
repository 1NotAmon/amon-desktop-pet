'use strict';

/**
 * Minimal PNG reader/writer (8-bit, non-interlaced) used by the character
 * builder so skin import works without Python / Pillow / numpy.
 */

const zlib = require('zlib');

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Decode a PNG buffer into { width, height, data } with RGBA bytes. */
function decodePng(buffer) {
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error('不是有效的 PNG 檔');
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idat = [];

  while (pos + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString('ascii', pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + length);
    pos += 12 + length;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') {
      palette = Buffer.from(data);
    } else if (type === 'tRNS') {
      trns = Buffer.from(data);
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data));
    } else if (type === 'IEND') {
      break;
    }
  }

  if (!width || !height) throw new Error('PNG 缺少 IHDR');
  if (interlace) throw new Error('不支援交錯式 PNG，請重新存檔後再匯入');

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`不支援的 PNG 色彩類型 ${colorType}`);
  const bitsPerPixel = channels * bitDepth;
  const bytesPerPixel = Math.max(1, Math.ceil(bitsPerPixel / 8));
  const stride = Math.ceil((width * bitsPerPixel) / 8);

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const pixels = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bytesPerPixel ? out[x - bytesPerPixel] : 0;
      const b = prev[x];
      const c = x >= bytesPerPixel ? prev[x - bytesPerPixel] : 0;
      let v = row[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) v += paeth(a, b, c);
      out[x] = v & 0xff;
    }
    prev = out;
  }

  const rgba = new Uint8Array(width * height * 4);
  const sample = (offset, index) => {
    if (bitDepth === 8) return pixels[offset + index];
    const bit = index * bitDepth;
    const byte = pixels[offset + (bit >> 3)];
    const shift = 8 - bitDepth - (bit & 7);
    const max = (1 << bitDepth) - 1;
    return Math.round(((byte >> shift) & max) * (255 / max));
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const offset = y * stride;
      if (colorType === 6) {
        rgba[o] = pixels[offset + x * 4];
        rgba[o + 1] = pixels[offset + x * 4 + 1];
        rgba[o + 2] = pixels[offset + x * 4 + 2];
        rgba[o + 3] = pixels[offset + x * 4 + 3];
      } else if (colorType === 2) {
        rgba[o] = pixels[offset + x * 3];
        rgba[o + 1] = pixels[offset + x * 3 + 1];
        rgba[o + 2] = pixels[offset + x * 3 + 2];
        rgba[o + 3] = 255;
      } else if (colorType === 0) {
        const v = sample(offset, x);
        rgba[o] = rgba[o + 1] = rgba[o + 2] = v;
        rgba[o + 3] = 255;
      } else if (colorType === 4) {
        const v = sample(offset, x * 2);
        rgba[o] = rgba[o + 1] = rgba[o + 2] = v;
        rgba[o + 3] = sample(offset, x * 2 + 1);
      } else if (colorType === 3) {
        const index = bitDepth === 8 ? pixels[offset + x] : sample(offset, x);
        const pi = Math.min(index, (palette ? palette.length : 256) / 3 - 1);
        rgba[o] = palette ? palette[pi * 3] : 0;
        rgba[o + 1] = palette ? palette[pi * 3 + 1] : 0;
        rgba[o + 2] = palette ? palette[pi * 3 + 2] : 0;
        rgba[o + 3] = trns && index < trns.length ? trns[index] : 255;
      }
    }
  }

  return { width, height, data: rgba };
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

/** Encode RGBA bytes into a PNG buffer. */
function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.subarray(y * stride, (y + 1) * stride)).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

module.exports = { decodePng, encodePng, crc32 };
