'use strict';

/**
 * Compile a Minecraft skin into a desktop-pet character pack.
 * JavaScript port of tools/petrender/build.py so importing a skin works in the
 * packaged app without Python installed.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { loadSkin, buildFaces } = require('./skin');
const { PROFILES, boxes } = require('./model');
const { projectBounds, renderBoxes } = require('./render');
const { CLIPS } = require('./anim');
const { encodePng } = require('./png');

const VIEWS = { front: 0.0, side: -45.0, back: 180.0 };
const PITCH = 8.0;
const PPU = 4;
const OUTLINE = 2;
const PAD = OUTLINE + 1;

/**
 * Build a character pack.
 * @returns {{manifest: object, outDir: string}}
 */
function build(skinPath, charId, name, profile, outDir, options = {}) {
  const ppu = options.ppu || PPU;
  const preview = options.preview !== false;
  const order = options.order === undefined ? 50 : options.order;
  const onProgress = options.onProgress || (() => {});

  const skin = loadSkin(skinPath);
  const faces = buildFaces(skin);
  const legH = (PROFILES[profile] || PROFILES.chibi).leg_h;
  const clipNames = options.clips || Object.keys(CLIPS);

  fs.mkdirSync(path.join(outDir, 'sheets'), { recursive: true });

  // ---- pass 1: bounds over every frame and view ---------------------------
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const posed = {};
  for (const cname of clipNames) {
    const frames = CLIPS[cname].frames(legH);
    posed[cname] = { frames, boxes: [] };
    for (const pose of frames) {
      const list = boxes(skin, faces, profile, pose);
      posed[cname].boxes.push(list);
      for (const yaw of Object.values(VIEWS)) {
        const b = projectBounds(list, yaw, PITCH);
        if (b[0] < minX) minX = b[0];
        if (b[1] > maxX) maxX = b[1];
        if (b[2] < minY) minY = b[2];
        if (b[3] > maxY) maxY = b[3];
      }
    }
  }

  const cellW = Math.ceil((maxX - minX) * ppu) + 2 * PAD;
  const cellH = Math.ceil((maxY - minY) * ppu) + 2 * PAD;
  const originX = (0 - minX) * ppu + PAD;
  const originY = (0 - minY) * ppu + PAD;
  const anchorX = originX;
  const anchorY = cellH - originY;

  // ---- pass 2: render ----------------------------------------------------
  const manifestClips = {};
  let done = 0;
  const total = clipNames.length * Object.keys(VIEWS).length;
  for (const cname of clipNames) {
    const { frames, boxes: posedBoxes } = posed[cname];
    const spec = CLIPS[cname];
    for (const [vname, yaw] of Object.entries(VIEWS)) {
      const sheetW = cellW * frames.length;
      const sheet = new Uint8Array(sheetW * cellH * 4);
      for (let f = 0; f < frames.length; f++) {
        const tile = renderBoxes(posedBoxes[f], cellW, cellH, ppu, originX, originY, yaw, PITCH, {
          ss: options.ss || 2,
          outline: OUTLINE
        });
        for (let y = 0; y < cellH; y++) {
          const src = y * cellW * 4;
          const dst = (y * sheetW + f * cellW) * 4;
          sheet.set(tile.subarray(src, src + cellW * 4), dst);
        }
      }
      const rel = `sheets/${cname}_${vname}.png`;
      fs.writeFileSync(path.join(outDir, rel), encodePng(sheetW, cellH, sheet));
      manifestClips[`${cname}/${vname}`] = {
        sheet: rel, frames: frames.length, fps: spec.fps, loop: spec.loop
      };
      done++;
      onProgress(done, total);
    }
  }

  const palette = skin.palette.slice(0, 12).map(([r, g, b, count]) => ({
    hex: '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''),
    count
  }));
  const digest = crypto.createHash('sha256').update(fs.readFileSync(skinPath)).digest('hex').slice(0, 16);

  const manifest = {
    id: charId,
    name,
    order,
    version: 1,
    generator: 'skin2pet-js 1.0',
    profile,
    ppu,
    cell: { w: cellW, h: cellH },
    anchor: { x: Math.round(anchorX * 10) / 10, y: Math.round(anchorY * 10) / 10 },
    views: Object.keys(VIEWS),
    clips: manifestClips,
    palette,
    source: { skin_sha256: digest, skin_size: [skin.image.width, skin.image.height] }
  };
  fs.writeFileSync(path.join(outDir, 'character.json'), JSON.stringify(manifest, null, 2), 'utf8');

  if (preview) {
    try {
      writeTurnaround(outDir, manifest, cellW, cellH);
    } catch (err) {
      // previews are a convenience only
    }
  }
  return { manifest, outDir };
}

/** Contact sheet of the idle pose in all three views. */
function writeTurnaround(outDir, manifest, cellW, cellH) {
  const labelH = 6;
  const W = cellW * 3;
  const H = cellH + labelH;
  const sheet = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    sheet[i * 4] = 245; sheet[i * 4 + 1] = 242; sheet[i * 4 + 2] = 236; sheet[i * 4 + 3] = 255;
  }
  manifest.views.forEach((view, i) => {
    const clip = manifest.clips[`idle/${view}`];
    if (!clip) return;
    const tile = decodeSheet(path.join(outDir, clip.sheet), cellW, cellH);
    for (let y = 0; y < cellH; y++) {
      const src = y * cellW * 4;
      const dst = ((y + labelH) * W + i * cellW) * 4;
      sheet.set(tile.subarray(src, src + cellW * 4), dst);
    }
  });
  fs.writeFileSync(path.join(outDir, 'preview_turnaround.png'), encodePng(W, H, sheet));
}

function decodeSheet(file, cellW, cellH) {
  const { decodePng } = require('./png');
  const img = decodePng(fs.readFileSync(file));
  return img.data.subarray(0, cellW * cellH * 4);
}

module.exports = { build, VIEWS, PITCH, PPU };
