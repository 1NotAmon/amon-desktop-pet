'use strict';

/**
 * Posed box model built from the parsed skin (port of tools/petrender/model.py).
 */

const PROFILES = {
  classic: { leg_h: 12.0, body_h: 12.0, arm_h: 12.0, head: 8.0, shoulder_drop: 1.0 },
  chibi: { leg_h: 10.2, body_h: 8.6, arm_h: 9.2, head: 10.6, shoulder_drop: 0.8 }
};

const DEG = Math.PI / 180;

/** Row-major 3x3 rotation, applied Z * Y * X. */
function euler(x = 0, y = 0, z = 0) {
  const cx = Math.cos(x * DEG), sx = Math.sin(x * DEG);
  const cy = Math.cos(y * DEG), sy = Math.sin(y * DEG);
  const cz = Math.cos(z * DEG), sz = Math.sin(z * DEG);
  const mx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const my = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const mz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  return mul(mz, mul(my, mx));
}

function mul(a, b) {
  const out = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
}

function apply(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
  ];
}

function pose(patch) {
  return {
    bob: 0, lean: 0,
    head: [0, 0, 0], body: [0, 0, 0],
    arm_r: [0, 0, 0], arm_l: [0, 0, 0],
    leg_r: [0, 0, 0], leg_l: [0, 0, 0],
    face: 'normal',
    ...patch
  };
}

/** Build every box for one pose. */
function boxes(skin, faces, profileName, p) {
  const prof = PROFILES[profileName] || PROFILES.chibi;
  const { leg_h, body_h, arm_h, head } = prof;
  const s = head / 8;
  const out = [];

  const add = (name, size, center, pivot, rot, tint = 1.0) => {
    const entry = faces[name];
    let base = entry.base;
    if (p.face !== 'normal' && base[`front@${p.face}`]) {
      base = { ...base, front: base[`front@${p.face}`] };
    }
    out.push({
      name,
      half: [size[0] / 2, size[1] / 2, size[2] / 2],
      center: [center[0], center[1] + p.bob, center[2]],
      pivot: [pivot[0], pivot[1] + p.bob, pivot[2]],
      rot: euler(rot[0], rot[1], rot[2]),
      base,
      overlay: entry.overlay,
      inflate: skin.parts[name].overlayInflate,
      tint
    });
  };

  const shoulder = leg_h + body_h - prof.shoulder_drop;
  add('right_leg', [4, leg_h, 4], [-2, leg_h / 2, 0], [-2, leg_h, 0], p.leg_r);
  add('left_leg', [4, leg_h, 4], [2, leg_h / 2, 0], [2, leg_h, 0], p.leg_l);
  add('body', [8, body_h, 4], [0, leg_h + body_h / 2, 0], [0, leg_h, 0], p.body);
  add('right_arm', [4, arm_h, 4], [-6, shoulder - arm_h / 2, 0], [-4.2, shoulder, 0], p.arm_r, 0.97);
  add('left_arm', [4, arm_h, 4], [6, shoulder - arm_h / 2, 0], [4.2, shoulder, 0], p.arm_l, 0.97);
  add('head', [8 * s, 8 * s, 8 * s], [0, leg_h + body_h + 4 * s, 0], [0, leg_h + body_h, 0], p.head);

  if (p.lean) {
    const r = euler(p.lean, 0, 0);
    for (const b of out) {
      b.center = apply(r, b.center);
      b.pivot = apply(r, b.pivot);
      b.rot = mul(r, b.rot);
    }
  }
  return out;
}

/** World transform of a box: world = R * local + T. */
function worldMatrix(box) {
  const r = box.rot;
  const d = [box.center[0] - box.pivot[0], box.center[1] - box.pivot[1], box.center[2] - box.pivot[2]];
  const t = apply(r, d);
  return {
    r,
    t: [box.pivot[0] + t[0], box.pivot[1] + t[1], box.pivot[2] + t[2]]
  };
}

function lerpPose(a, b, t) {
  const mix = (x, y) => x + (y - x) * t;
  const out = pose({ face: b.face });
  out.bob = mix(a.bob, b.bob);
  out.lean = mix(a.lean, b.lean);
  for (const f of ['head', 'body', 'arm_r', 'arm_l', 'leg_r', 'leg_l']) {
    out[f] = [mix(a[f][0], b[f][0]), mix(a[f][1], b[f][1]), mix(a[f][2], b[f][2])];
  }
  return out;
}

module.exports = { PROFILES, euler, apply, mul, pose, boxes, worldMatrix, lerpPose };
