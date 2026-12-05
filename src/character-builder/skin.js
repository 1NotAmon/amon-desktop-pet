'use strict';

/**
 * Parse a 64x64 (or legacy 64x32) Minecraft skin into per-part, per-face
 * textures.  Mirrors tools/petrender/skinparse.py so the JavaScript builder
 * produces the same character packs as the Python pipeline.
 *
 * Coordinates: 1 unit = 1 skin texel, x right, y up, z towards the viewer.
 */

const { decodePng } = require('./png');

const SKIN_LAYOUT = {
  head: { u: 0, v: 0, w: 8, h: 8, d: 8, ou: 32, ov: 0 },
  body: { u: 16, v: 16, w: 8, h: 12, d: 4, ou: 16, ov: 32 },
  right_arm: { u: 40, v: 16, w: 4, h: 12, d: 4, ou: 40, ov: 32 },
  right_leg: { u: 0, v: 16, w: 4, h: 12, d: 4, ou: 0, ov: 32 },
  left_arm: { u: 32, v: 48, w: 4, h: 12, d: 4, ou: 48, ov: 48 },
  left_leg: { u: 16, v: 48, w: 4, h: 12, d: 4, ou: 0, ov: 48 }
};

const PART_ORDER = ['head', 'body', 'right_arm', 'right_leg', 'left_arm', 'left_leg'];

function faceBoxes(u, v, w, h, d) {
  return {
    top: [u + d, v, w, d],
    bottom: [u + d + w, v, w, d],
    right: [u, v + d, d, h],
    front: [u + d, v + d, w, h],
    left: [u + d + w, v + d, d, h],
    back: [u + d + w + d, v + d, w, h]
  };
}

/** Crop a rectangle out of the RGBA skin into its own { w, h, data } texture. */
function crop(image, box) {
  const [x, y, w, h] = box;
  const data = new Uint8Array(w * h * 4);
  for (let row = 0; row < h; row++) {
    const src = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(src, src + w * 4), row * w * 4);
  }
  return { w, h, data };
}

function pixel(tex, x, y) {
  const o = (y * tex.w + x) * 4;
  return [tex.data[o], tex.data[o + 1], tex.data[o + 2], tex.data[o + 3]];
}

function setPixel(tex, x, y, rgba) {
  const o = (y * tex.w + x) * 4;
  tex.data[o] = rgba[0];
  tex.data[o + 1] = rgba[1];
  tex.data[o + 2] = rgba[2];
  tex.data[o + 3] = rgba[3];
}

/** Most common opaque colour of a face, used as the "background" skin tone. */
function dominantColor(tex) {
  const counts = new Map();
  for (let i = 0; i < tex.data.length; i += 4) {
    if (tex.data[i + 3] < 250) continue;
    const key = (tex.data[i] << 16) | (tex.data[i + 1] << 8) | tex.data[i + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let best = 0xfef6d5;
  let bestCount = -1;
  for (const [key, count] of counts) {
    if (count > bestCount) { bestCount = count; best = key; }
  }
  return [(best >> 16) & 255, (best >> 8) & 255, best & 255, 255];
}

function eyePixels(front, bg) {
  const eyes = [];
  for (let y = Math.floor(front.h / 2); y < front.h; y++) {
    for (let x = 0; x < front.w; x++) {
      const px = pixel(front, x, y);
      if (px[3] > 0 && !(px[0] === bg[0] && px[1] === bg[1] && px[2] === bg[2] && px[3] === bg[3])) {
        eyes.push([x, y]);
      }
    }
  }
  return eyes;
}

function makeBlinkFace(front, bg, line = [58, 36, 36, 255]) {
  const out = { w: front.w, h: front.h, data: Uint8Array.from(front.data) };
  const eyes = eyePixels(front, bg);
  for (const [x, y] of eyes) setPixel(out, x, y, bg);
  if (eyes.length) {
    const cols = [...new Set(eyes.map(([x]) => x))].sort((a, b) => a - b);
    const yline = Math.max(...eyes.map(([, y]) => y));
    for (const x of cols) setPixel(out, x, yline, line);
  }
  return out;
}

function makeSleepFace(front, bg, line = [58, 36, 36, 255]) {
  const out = makeBlinkFace(front, bg, line);
  const cx = Math.floor(out.w / 2);
  setPixel(out, cx - 1, out.h - 2, line);
  setPixel(out, cx, out.h - 2, line);
  return out;
}

function makeYawnFace(front, bg, line = [58, 36, 36, 255], mouth = [146, 7, 7, 255]) {
  const out = makeBlinkFace(front, bg, line);
  const cx = Math.floor(out.w / 2);
  setPixel(out, cx - 1, out.h - 3, mouth);
  setPixel(out, cx, out.h - 3, mouth);
  setPixel(out, cx - 1, out.h - 2, line);
  setPixel(out, cx, out.h - 2, line);
  return out;
}

/** Load a skin file and return { parts, palette, image }. */
function loadSkin(file) {
  const image = decodePng(require('fs').readFileSync(file));
  if (!((image.width === 64 && image.height === 64) || (image.width === 64 && image.height === 32))) {
    throw new Error(`不支援的 Skin 尺寸 ${image.width}x${image.height}，請使用 64x64 或 64x32`);
  }
  const parts = {};
  for (const name of PART_ORDER) {
    const lay = SKIN_LAYOUT[name];
    const boxes = faceBoxes(lay.u, lay.v, lay.w, lay.h, lay.d);
    const base = {};
    const overlay = {};
    let overlayPixels = 0;
    for (const [face, box] of Object.entries(boxes)) {
      base[face] = crop(image, box);
      if (image.height >= 64) {
        overlay[face] = crop(image, faceBoxes(lay.ou, lay.ov, lay.w, lay.h, lay.d)[face]);
        for (let i = 3; i < overlay[face].data.length; i += 4) if (overlay[face].data[i] > 0) overlayPixels++;
      }
    }
    parts[name] = {
      name,
      size: [lay.w, lay.h, lay.d],
      base,
      overlay: overlayPixels > 0 ? overlay : null,
      overlayInflate: name === 'head' ? 0.5 : 0.25
    };
  }

  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3] === 0) continue;
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const palette = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => [(key >> 16) & 255, (key >> 8) & 255, key & 255, count]);

  return { image, parts, palette };
}

/** Build the face variants (blink / sleep / yawn) for every part. */
function buildFaces(skin) {
  const faces = {};
  for (const [name, part] of Object.entries(skin.parts)) {
    const base = { ...part.base };
    if (name === 'head') {
      const bg = dominantColor(base.front);
      base['front@blink'] = makeBlinkFace(base.front, bg);
      base['front@sleep'] = makeSleepFace(base.front, bg);
      base['front@yawn'] = makeYawnFace(base.front, bg);
    }
    faces[name] = { base, overlay: part.overlay };
  }
  return faces;
}

module.exports = {
  SKIN_LAYOUT,
  PART_ORDER,
  loadSkin,
  buildFaces,
  makeBlinkFace,
  makeSleepFace,
  makeYawnFace,
  dominantColor
};
