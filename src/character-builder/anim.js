'use strict';

/**
 * Animation clips as pose functions (port of tools/petrender/anim.py).
 * Angles in degrees, units in skin texels.
 */

const { pose, lerpPose } = require('./model');

const TAU = Math.PI * 2;
const t = (i, n) => (TAU * i) / n;

function idle(leg_h = 8.6, n = 6) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    frames.push(pose({
      bob: 0.3 * Math.sin(a),
      head: [1.2 * Math.sin(a + 0.6), 2.2 * Math.sin(a), 0],
      body: [0, 0, 0.8 * Math.sin(a + 1.2)],
      arm_r: [2.5 * Math.sin(a + 0.4), 0, -3.0 - 1.2 * Math.sin(a)],
      arm_l: [2.5 * Math.sin(a + 0.4), 0, 3.0 + 1.2 * Math.sin(a)],
      leg_r: [0, 0, -1.0], leg_l: [0, 0, 1.0]
    }));
  }
  return frames;
}

function blink() {
  return [pose({ face: 'normal' }), pose({ face: 'blink' }), pose({ face: 'blink' }), pose({ face: 'normal' })];
}

function walk(leg_h = 8.6, n = 8, amp = 30.0) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    const s = Math.sin(a);
    frames.push(pose({
      bob: 0.55 * Math.abs(Math.sin(a * 2)) - 0.15,
      lean: 2.0,
      head: [-1.0 + 1.0 * Math.cos(a * 2), 2.0 * s, 0],
      body: [0, 2.0 * s, 0],
      leg_r: [amp * s, 0, -1.0],
      leg_l: [-amp * s, 0, 1.0],
      arm_r: [-0.8 * amp * s, 0, -3.0],
      arm_l: [0.8 * amp * s, 0, 3.0]
    }));
  }
  return frames;
}

function run(leg_h = 8.6, n = 8, amp = 46.0) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    const s = Math.sin(a);
    frames.push(pose({
      bob: 0.95 * Math.abs(Math.sin(a * 2)) - 0.25,
      lean: 8.0,
      head: [-3.0 + 2.0 * Math.cos(a * 2), 3.0 * s, 0],
      body: [0, 3.0 * s, 0],
      leg_r: [amp * s, 0, -2.0],
      leg_l: [-amp * s, 0, 2.0],
      arm_r: [-0.9 * amp * s, 0, -10.0],
      arm_l: [0.9 * amp * s, 0, 10.0]
    }));
  }
  return frames;
}

function wave(leg_h = 8.6, n = 8) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    const swing = 12 * Math.sin(a * 2);
    frames.push(pose({
      bob: 0.15 * Math.sin(a),
      head: [2.0, -6.0, -4.0],
      body: [0, 0, -2.0],
      arm_r: [0, 0, -4.0],
      arm_l: [swing, 0, 122.0 + 4 * Math.sin(a)],
      leg_r: [0, 0, -1.0], leg_l: [0, 0, 1.0]
    }));
  }
  return frames;
}

function dance(leg_h = 8.6, n = 8) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    const s = Math.sin(a), c = Math.cos(a);
    frames.push(pose({
      bob: 0.55 * Math.abs(s) - 0.2,
      lean: 3.0 * s,
      head: [2.0 * c, 10.0 * s, -5.0 * s],
      body: [0, 7.0 * s, 4.0 * s],
      arm_r: [-15.0 + 20.0 * s, 0, -(72.0 - 46.0 * s)],
      arm_l: [-15.0 - 20.0 * s, 0, 72.0 + 46.0 * s],
      leg_r: [10.0 * s, 0, -7.0],
      leg_l: [-10.0 * s, 0, 7.0]
    }));
  }
  return frames;
}

function crouch(leg_h = 8.6, n = 4) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    frames.push(pose({
      bob: -1.5 + 0.15 * Math.sin(a),
      lean: 20.0,
      head: [10.0, 0, 0],
      arm_r: [-34.0, 0, -14.0],
      arm_l: [-34.0, 0, 14.0],
      leg_r: [9.0, 0, -13.0],
      leg_l: [9.0, 0, 13.0]
    }));
  }
  return frames;
}

function yawn(leg_h = 8.6, n = 8) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const k = Math.sin(Math.PI * u);
    frames.push(pose({
      bob: 0.2 * k,
      head: [-10.0 * k, 0, 0],
      arm_r: [-10.0 * k, 0, -(30.0 + 95.0 * k)],
      arm_l: [-10.0 * k, 0, 30.0 + 95.0 * k],
      leg_r: [0, 0, -1.0], leg_l: [0, 0, 1.0],
      face: k > 0.25 ? 'yawn' : 'normal'
    }));
  }
  return frames;
}

function lookaround(leg_h = 8.6, n = 8) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    const s = Math.sin(a);
    frames.push(pose({
      bob: 0.1 * Math.sin(a * 2),
      head: [0, 32.0 * s, 3.0 * s],
      body: [0, 6.0 * s, 0],
      arm_r: [0, 0, -3.0], arm_l: [0, 0, 3.0],
      leg_r: [0, 0, -1.0], leg_l: [0, 0, 1.0]
    }));
  }
  return frames;
}

function stretch(leg_h = 8.6, n = 8) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const k = Math.sin(Math.PI * u);
    frames.push(pose({
      bob: 0.35 * k,
      lean: -4.0 * k,
      head: [-6.0 * k, 0, 0],
      arm_r: [0, 0, -(10.0 + 140.0 * k)],
      arm_l: [0, 0, 10.0 + 140.0 * k],
      leg_r: [0, 0, -3.0], leg_l: [0, 0, 3.0],
      face: k > 0.55 ? 'yawn' : 'normal'
    }));
  }
  return frames;
}

function fall(leg_h = 8.6, n = 4) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    const s = Math.sin(a);
    frames.push(pose({
      head: [-8.0, 0, 0],
      arm_r: [-20.0 * s, 0, -150.0 - 8.0 * s],
      arm_l: [20.0 * s, 0, 150.0 + 8.0 * s],
      leg_r: [22.0 + 8.0 * s, 0, -6.0],
      leg_l: [-22.0 - 8.0 * s, 0, 6.0]
    }));
  }
  return frames;
}

function recover(leg_h = 8.6, n = 6) {
  const sit = sitPose(leg_h);
  const mid = pose({
    bob: -(leg_h * 0.35), lean: 14.0, head: [12.0, 0, 0],
    arm_r: [-30.0, 0, -8.0], arm_l: [-30.0, 0, 8.0],
    leg_r: [30.0, 0, -3.0], leg_l: [30.0, 0, 3.0]
  });
  const stand = pose({
    leg_r: [0, 0, -1.0], leg_l: [0, 0, 1.0],
    arm_r: [0, 0, -3.0], arm_l: [0, 0, 3.0]
  });
  const frames = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    if (u < 0.55) frames.push(lerpPose(sit, mid, Math.min(1.0, u / 0.55)));
    else frames.push(lerpPose(mid, stand, (u - 0.55) / 0.45));
  }
  return frames;
}

function peek(leg_h = 8.6, n = 6) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    const s = Math.sin(a);
    frames.push(pose({
      bob: -0.2,
      head: [2.0, 28.0 + 6.0 * s, -10.0],
      body: [0, 10.0, -6.0],
      arm_r: [0, 0, -4.0],
      arm_l: [-35.0, 0, 20.0],
      leg_r: [0, 0, -2.0], leg_l: [0, 0, 2.0]
    }));
  }
  return frames;
}

function sitPose(leg_h = 8.6) {
  return pose({
    bob: -(leg_h - 1.0),
    lean: -3.0,
    head: [7.0, 0, 0],
    arm_r: [-38.0, 0, -10.0],
    arm_l: [-38.0, 0, 10.0],
    leg_r: [84.0, 0, -10.0],
    leg_l: [84.0, 0, 10.0]
  });
}

function sit(leg_h = 8.6, n = 4) {
  const base = sitPose(leg_h);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    frames.push({
      ...base,
      head: [base.head[0] + 1.2 * Math.sin(a + 0.4), 4.0 * Math.sin(a), 0],
      body: [...base.body], arm_r: [...base.arm_r], arm_l: [...base.arm_l],
      leg_r: [...base.leg_r], leg_l: [...base.leg_l],
      bob: base.bob + 0.18 * Math.sin(a)
    });
  }
  return frames;
}

function sleep(leg_h = 8.6, n = 4) {
  const base = sitPose(leg_h);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    frames.push({
      ...base,
      head: [base.head[0] + 3.0 * Math.sin(a + 0.5), 0, 3.0],
      body: [...base.body], arm_r: [...base.arm_r], arm_l: [...base.arm_l],
      leg_r: [...base.leg_r], leg_l: [...base.leg_l],
      bob: base.bob + 0.22 * Math.sin(a),
      face: 'sleep'
    });
  }
  return frames;
}

function sleepdeep(leg_h = 8.6, n = 6) {
  const base = sitPose(leg_h);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    frames.push({
      ...base,
      head: [24.0 + 2.0 * Math.sin(a), 6.0, 6.0],
      body: [...base.body],
      arm_r: [-70.0, 0, -12.0], arm_l: [-70.0, 0, 12.0],
      leg_r: [88.0, 0, -12.0], leg_l: [88.0, 0, 12.0],
      bob: base.bob - 0.5 + 0.12 * Math.sin(a),
      face: 'sleep'
    });
  }
  return frames;
}

function sitedge(leg_h = 8.6, n = 6) {
  const base = sitPose(leg_h);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    const s = Math.sin(a);
    frames.push({
      ...base,
      head: [4.0, 8.0 * s, 0],
      body: [...base.body], arm_r: [...base.arm_r], arm_l: [...base.arm_l],
      leg_r: [84.0 + 6.0 * s, 0, -4.0], leg_l: [84.0 - 6.0 * s, 0, 4.0],
      bob: base.bob + 0.15 * s
    });
  }
  return frames;
}

function drag(leg_h = 8.6, n = 4) {
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = t(i, n);
    frames.push(pose({
      head: [-4.0, 0, 3.0 * Math.sin(a)],
      arm_r: [0, 0, -138.0 - 4 * Math.sin(a)],
      arm_l: [0, 0, 138.0 + 4 * Math.sin(a)],
      leg_r: [18.0 * Math.sin(a), 0, -4.0],
      leg_l: [-18.0 * Math.sin(a), 0, 4.0]
    }));
  }
  return frames;
}

function happy(leg_h = 8.6, n = 8) {
  const keys = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    let bob, legs;
    if (u < 0.2) { bob = -0.9 * (u / 0.2); legs = 6.0; }
    else if (u < 0.6) { const k = (u - 0.2) / 0.4; bob = 3.2 * Math.sin(Math.PI * k); legs = 10.0; }
    else { const k = (u - 0.6) / 0.4; bob = 0.6 * Math.sin(Math.PI * k); legs = 4.0; }
    const arms = 70.0 * Math.max(0.0, Math.sin(Math.PI * u));
    keys.push(pose({
      bob,
      head: [-4.0 * Math.sin(Math.PI * u), 0, 0],
      arm_r: [0, 0, -arms - 3], arm_l: [0, 0, arms + 3],
      leg_r: [legs, 0, -2.0], leg_l: [-legs, 0, 2.0]
    }));
  }
  return keys;
}

const CLIPS = {
  idle: { frames: idle, fps: 6, loop: true },
  walk: { frames: walk, fps: 12, loop: true },
  run: { frames: run, fps: 15, loop: true },
  wave: { frames: wave, fps: 12, loop: false },
  dance: { frames: dance, fps: 10, loop: true },
  crouch: { frames: crouch, fps: 6, loop: true },
  yawn: { frames: yawn, fps: 6, loop: false },
  lookaround: { frames: lookaround, fps: 6, loop: true },
  stretch: { frames: stretch, fps: 8, loop: false },
  fall: { frames: fall, fps: 10, loop: true },
  recover: { frames: recover, fps: 9, loop: false },
  peek: { frames: peek, fps: 5, loop: true },
  sit: { frames: sit, fps: 4, loop: true },
  sitedge: { frames: sitedge, fps: 5, loop: true },
  sleep: { frames: sleep, fps: 3, loop: true },
  sleepdeep: { frames: sleepdeep, fps: 2, loop: true },
  drag: { frames: drag, fps: 8, loop: true },
  happy: { frames: happy, fps: 14, loop: false },
  blink: { frames: blink, fps: 12, loop: false }
};

module.exports = { CLIPS };
