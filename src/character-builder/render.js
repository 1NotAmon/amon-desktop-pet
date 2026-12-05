'use strict';

/**
 * Orthographic box-model renderer (port of tools/petrender/render.py).
 *
 * Every body part is a cuboid with six face textures.  Faces are rasterised
 * into a depth buffer so occlusion, the inflated overlay layer and posed limbs
 * stay correct in the front / side / back views.
 */

const { worldMatrix, apply } = require('./model');

const FACE_SHADE = { top: 1.02, bottom: 0.66, front: 0.98, right: 0.88, left: 0.82, back: 0.92 };
const DEG = Math.PI / 180;

const FACE_DEFS = [
  { face: 'right', axis: 0, sign: 1, a1: 1, a2: 2 },
  { face: 'left', axis: 0, sign: -1, a1: 1, a2: 2 },
  { face: 'top', axis: 1, sign: 1, a1: 0, a2: 2 },
  { face: 'bottom', axis: 1, sign: -1, a1: 0, a2: 2 },
  { face: 'front', axis: 2, sign: 1, a1: 0, a2: 1 },
  { face: 'back', axis: 2, sign: -1, a1: 0, a2: 1 }
];

function camera(yawDeg, pitchDeg) {
  const yaw = yawDeg * DEG;
  const pitch = pitchDeg * DEG;
  const fwd = [-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  let right = [
    fwd[1] * 0 - fwd[2] * 1,
    fwd[2] * 0 - fwd[0] * 0,
    fwd[0] * 1 - fwd[1] * 0
  ];
  const len = Math.hypot(right[0], right[1], right[2]) || 1;
  right = [right[0] / len, right[1] / len, right[2] / len];
  const up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0]
  ];
  return { fwd, right, up };
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Bounds of the projected model in world units: [minX, maxX, minY, maxY]. */
function projectBounds(boxes, yaw, pitch) {
  const cam = camera(yaw, pitch);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const box of boxes) {
    const { r, t } = worldMatrix(box);
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        for (let sz = -1; sz <= 1; sz += 2) {
          const local = [sx * box.half[0], sy * box.half[1], sz * box.half[2]];
          const w = apply(r, local);
          const p = [w[0] + t[0], w[1] + t[1], w[2] + t[2]];
          const x = dot(p, cam.right);
          const y = dot(p, cam.up);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  return [minX, maxX, minY, maxY];
}

function texel(tex, u, v) {
  let xi = Math.floor(u * tex.w);
  let yi = Math.floor(v * tex.h);
  if (xi < 0) xi = 0; else if (xi > tex.w - 1) xi = tex.w - 1;
  if (yi < 0) yi = 0; else if (yi > tex.h - 1) yi = tex.h - 1;
  return (yi * tex.w + xi) * 4;
}

/**
 * Render one pose to an RGBA buffer of cellW x cellH.
 * originX / originY are the output-pixel coordinates of the world origin,
 * measured from the cell's bottom-left corner.
 */
function renderBoxes(boxes, cellW, cellH, ppu, originX, originY, yaw, pitch, options = {}) {
  const ss = options.ss || 2;
  const outline = options.outline === undefined ? 2 : options.outline;
  const outlineColor = options.outlineColor || [38, 24, 24];

  const W = cellW * ss;
  const H = cellH * ss;
  const cam = camera(yaw, pitch);
  const ppuS = ppu * ss;
  const ox = originX * ss;
  const oy = originY * ss;
  const zbuf = new Float64Array(W * H).fill(Infinity);
  const img = new Float32Array(W * H * 4);

  for (const box of boxes) {
    const { r, t } = worldMatrix(box);
    const layers = [{ tex: box.base, inflate: 0 }];
    if (box.overlay) layers.push({ tex: box.overlay, inflate: box.inflate });

    for (const layer of layers) {
      const half = [
        box.half[0] + layer.inflate,
        box.half[1] + layer.inflate,
        box.half[2] + layer.inflate
      ];

      for (const fd of FACE_DEFS) {
        const tex = layer.tex[fd.face];
        if (!tex) continue;

        const nLocal = [0, 0, 0];
        nLocal[fd.axis] = fd.sign;
        const nWorld = apply(r, nLocal);
        if (dot(nWorld, cam.fwd) >= -1e-9) continue; // facing away

        const h1 = half[fd.a1];
        const h2 = half[fd.a2];
        const e1 = [0, 0, 0]; e1[fd.a1] = 1;
        const e2 = [0, 0, 0]; e2[fd.a2] = 1;
        const centerLocal = [0, 0, 0];
        centerLocal[fd.axis] = fd.sign * half[fd.axis];

        const w1 = apply(r, [e1[0] * 2 * h1, e1[1] * 2 * h1, e1[2] * 2 * h1]);
        const w2 = apply(r, [e2[0] * 2 * h2, e2[1] * 2 * h2, e2[2] * 2 * h2]);
        const wc = apply(r, centerLocal);
        const pc = [wc[0] + t[0], wc[1] + t[1], wc[2] + t[2]];

        const d1x = dot(w1, cam.right) * ppuS;
        const d1y = -dot(w1, cam.up) * ppuS;
        const d2x = dot(w2, cam.right) * ppuS;
        const d2y = -dot(w2, cam.up) * ppuS;
        const dep0 = dot(pc, cam.fwd);
        const dep1 = dot(w1, cam.fwd);
        const dep2 = dot(w2, cam.fwd);

        // S0 is the projected face corner at (t1, t2) = (0, 0), i.e. the face
        // centre shifted by half of each basis vector.
        const s0x = dot(pc, cam.right) * ppuS + ox - (d1x + d2x) / 2;
        const s0y = H - oy - dot(pc, cam.up) * ppuS - (d1y + d2y) / 2;
        const dep = dep0 - (dep1 + dep2) / 2;

        const det = d1x * d2y - d1y * d2x;
        if (Math.abs(det) < 1e-9) continue;

        let minX = Math.min(s0x, s0x + d1x, s0x + d2x, s0x + d1x + d2x);
        let maxX = Math.max(s0x, s0x + d1x, s0x + d2x, s0x + d1x + d2x);
        let minY = Math.min(s0y, s0y + d1y, s0y + d2y, s0y + d1y + d2y);
        let maxY = Math.max(s0y, s0y + d1y, s0y + d2y, s0y + d1y + d2y);
        const x0 = Math.max(0, Math.floor(minX));
        const x1 = Math.min(W - 1, Math.ceil(maxX));
        const y0 = Math.max(0, Math.floor(minY));
        const y1 = Math.min(H - 1, Math.ceil(maxY));
        if (x1 < x0 || y1 < y0) continue;

        const shade = (FACE_SHADE[fd.face] || 1) * box.tint;
        const inv = 1 / det;

        for (let py = y0; py <= y1; py++) {
          const sy = py + 0.5 - s0y;
          for (let px = x0; px <= x1; px++) {
            const sx = px + 0.5 - s0x;
            const t1 = (sx * d2y - sy * d2x) * inv;
            if (t1 < 0 || t1 > 1) continue;
            const t2 = (d1x * sy - d1y * sx) * inv;
            if (t2 < 0 || t2 > 1) continue;

            const depth = dep + t1 * dep1 + t2 * dep2;
            const i = py * W + px;
            if (depth >= zbuf[i]) continue;

            const a1 = 2 * t1 - 1;
            const a2 = 2 * t2 - 1;
            const p = [0, 0, 0];
            p[fd.axis] = centerLocal[fd.axis];
            p[fd.a1] = a1 * h1;
            p[fd.a2] = a2 * h2;

            let u, v;
            const hx = half[0], hy = half[1], hz = half[2];
            if (fd.face === 'front') { u = (p[0] + hx) / (2 * hx); v = (hy - p[1]) / (2 * hy); }
            else if (fd.face === 'back') { u = (hx - p[0]) / (2 * hx); v = (hy - p[1]) / (2 * hy); }
            else if (fd.face === 'right') { u = (p[2] + hz) / (2 * hz); v = (hy - p[1]) / (2 * hy); }
            else if (fd.face === 'left') { u = (hz - p[2]) / (2 * hz); v = (hy - p[1]) / (2 * hy); }
            else if (fd.face === 'top') { u = (p[0] + hx) / (2 * hx); v = (hz - p[2]) / (2 * hz); }
            else { u = (p[0] + hx) / (2 * hx); v = (p[2] + hz) / (2 * hz); }

            const o = texel(tex, u, v);
            const alpha = tex.data[o + 3] / 255;
            if (alpha <= 0.02) continue;

            zbuf[i] = depth;
            const b = i * 4;
            img[b] = (tex.data[o] / 255) * shade;
            img[b + 1] = (tex.data[o + 1] / 255) * shade;
            img[b + 2] = (tex.data[o + 2] / 255) * shade;
            img[b + 3] = alpha;
          }
        }
      }
    }
  }

  // supersample downsample
  const out = new Float32Array(cellW * cellH * 4);
  if (ss > 1) {
    for (let y = 0; y < cellH; y++) {
      for (let x = 0; x < cellW; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let dy = 0; dy < ss; dy++) {
          for (let dx = 0; dx < ss; dx++) {
            const i = ((y * ss + dy) * W + (x * ss + dx)) * 4;
            r += img[i]; g += img[i + 1]; b += img[i + 2]; a += img[i + 3];
          }
        }
        const n = ss * ss;
        const o = (y * cellW + x) * 4;
        out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n;
      }
    }
  } else {
    out.set(img);
  }

  // outline ring
  if (outline > 0) {
    const mask = new Uint8Array(cellW * cellH);
    for (let i = 0; i < mask.length; i++) mask[i] = out[i * 4 + 3] > 0.35 ? 1 : 0;
    let grown = mask;
    for (let step = 0; step < outline; step++) {
      const next = Uint8Array.from(grown);
      for (let y = 0; y < cellH; y++) {
        for (let x = 0; x < cellW; x++) {
          if (grown[y * cellW + x]) continue;
          const up = y > 0 && grown[(y - 1) * cellW + x];
          const down = y < cellH - 1 && grown[(y + 1) * cellW + x];
          const left = x > 0 && grown[y * cellW + x - 1];
          const right = x < cellW - 1 && grown[y * cellW + x + 1];
          if (up || down || left || right) next[y * cellW + x] = 1;
        }
      }
      grown = next;
    }
    for (let i = 0; i < mask.length; i++) {
      if (grown[i] && !mask[i]) {
        const o = i * 4;
        out[o] = outlineColor[0] / 255;
        out[o + 1] = outlineColor[1] / 255;
        out[o + 2] = outlineColor[2] / 255;
        out[o + 3] = 1;
      }
    }
  }

  const bytes = new Uint8Array(cellW * cellH * 4);
  for (let i = 0; i < bytes.length; i++) {
    const v = out[i];
    bytes[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
  }
  return bytes;
}

module.exports = { camera, projectBounds, renderBoxes, FACE_SHADE };
