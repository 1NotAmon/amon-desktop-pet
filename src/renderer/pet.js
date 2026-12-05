'use strict';

(() => {
  const API = window.petAPI;
  const CLIPS = window.CLIP_REGISTRY;
  const SIDE_CLIPS = window.SIDE_VIEW_CLIPS;
  const canvas = document.getElementById('pet');
  const ctx = canvas.getContext('2d');
  const bubble = document.getElementById('bubble');
  const bubbleText = document.getElementById('bubble-text');
  const debugEl = document.getElementById('debug');

  const BUBBLE_SPACE = 104;
  const SIDE_PADDING = 28;
  const WALK_SPEED = 52;       // px per second at scale 1
  const RUN_SPEED = 132;
  const GRAVITY = 2400;        // px / s^2
  const BUBBLE_MS = 3400;

  const LINES = {
    poke: ['嘿嘿！', '今天也要加油喔！', '要記得喝水～', '陪我玩一下嘛！', '癢癢的！', '你回來啦！'],
    wave: ['嗨嗨～', '我在這裡！', '看到你了！'],
    drag: ['哇啊——', '放我下來啦！', '飛起來了！'],
    land: ['安全著陸！', '呼～', '站穩了！'],
    sleep: ['Zzz…', '好睏…', '晚安…'],
    dance: ['一起跳舞吧！', '♪～', '節奏感！'],
    yawn: ['哈——啊～', '好想睡…'],
    peek: ['我看看…', '有人嗎？'],
    greet: ['嗨！我是 {name}！', '你好呀，我是 {name}～']
  };

  const S = {
    ready: false,
    chars: [],
    manifest: null,
    char: null,
    behavior: null,
    settings: {},
    scale: 1,
    pos: { x: 0, y: 0 },
    sent: { x: null, y: null },
    area: { x: 0, y: 0, width: 0, height: 0 },
    displays: [],
    clip: 'idle',
    clipT: 0,
    clipPriority: 0,
    prevClip: 'idle',
    returnTo: 'idle',
    holdUntil: 0,
    dir: 'front',
    facing: 1,
    walk: null,
    vy: 0,
    squash: 0,
    sway: 0,
    swayV: 0,
    lookShift: 0,
    inertia: 0,
    dragging: false,
    hovering: false,
    lastInteract: 0,
    idleSeconds: 0,
    idleResting: false,
    cursor: null,
    blinkAt: 0,
    blinkT: -1,
    bubbleUntil: 0,
    cssW: 100,
    cssH: 100,
    dpr: 1,
    dev: false,
    fps: 0,
    paused: false,
    rafId: 0,
    lastTs: 0,
    lastDraw: 0,
    awareness: null,
    lastAuto: ''
  };

  // offscreen 1:1 sprite used for per-pixel hit testing
  const hitCanvas = document.createElement('canvas');
  const hitCtx = hitCanvas.getContext('2d', { willReadFrequently: true });
  let hitKey = '';
  let lastIgnore = null;

  const now = () => performance.now();
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  // -------------------------------------------------------------------------
  // tiny synthesised sound effects (no asset files, no external library)
  // -------------------------------------------------------------------------
  let audio = null;
  function tone(freq, dur, type = 'sine', level = 1) {
    if (!S.settings.soundEnabled) return;
    const vol = Math.max(0, Math.min(1, Number(S.settings.masterVolume ?? 0.6))) * level;
    if (vol <= 0.002) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const t0 = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.11 * vol, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain).connect(audio.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (e) { /* audio device unavailable */ }
  }

  const SFX = {
    click: () => tone(880, 0.09, 'triangle'),
    wave: () => { tone(660, 0.1); setTimeout(() => tone(990, 0.12), 95); },
    land: () => tone(170, 0.16, 'sine', 1.3),
    dance: () => { tone(523, 0.12); setTimeout(() => tone(659, 0.12), 110); setTimeout(() => tone(784, 0.16), 220); },
    sleep: () => tone(330, 0.5, 'sine', 0.5)
  };
  function sfx(name) {
    if (SFX[name]) SFX[name]();
  }

  // -------------------------------------------------------------------------
  // layout
  // -------------------------------------------------------------------------
  function layout() {
    const cell = S.manifest.cell;
    S.cssW = Math.round(cell.w * S.scale);
    S.cssH = Math.round(cell.h * S.scale);
    S.dpr = S.settings.lowPowerMode ? 1 : (window.devicePixelRatio || 1);
    canvas.style.width = `${S.cssW}px`;
    canvas.style.height = `${S.cssH}px`;
    canvas.width = Math.round(S.cssW * S.dpr);
    canvas.height = Math.round(S.cssH * S.dpr);
    ctx.imageSmoothingEnabled = false;

    hitCanvas.width = cell.w;
    hitCanvas.height = cell.h;
    hitKey = '';

    bubble.style.bottom = `${S.cssH + 10}px`;
    bubble.style.maxWidth = `${Math.max(180, S.cssW + 40)}px`;
    S.groundY = S.area.y + S.area.height - (S.cssH + BUBBLE_SPACE);
  }

  function applyPos(force = false) {
    if (S.paused || S.dragging) return;
    const x = Math.round(S.pos.x);
    const y = Math.round(S.pos.y);
    if (force || Math.abs(x - S.sent.x) >= 1 || Math.abs(y - S.sent.y) >= 1) {
      API.move(x, y);
      S.sent = { x, y };
    }
  }

  function syncArea(area) {
    S.area = area;
    S.groundY = area.y + area.height - (S.cssH + BUBBLE_SPACE);
  }

  // -------------------------------------------------------------------------
  // clip state machine
  // -------------------------------------------------------------------------
  function play(name, opts = {}) {
    const spec = CLIPS[name];
    if (!spec) return false;
    if (!opts.force && spec.priority < S.clipPriority) return false;
    if (S.clip === name && !opts.restart) {
      if (opts.holdMs) S.holdUntil = now() + opts.holdMs;
      return true;
    }
    const interrupted = S.clip;
    const interruptedLoops = CLIPS[interrupted] && CLIPS[interrupted].loop;
    S.prevClip = interrupted;
    S.clip = name;
    S.clipT = 0;
    S.clipPriority = spec.priority;
    S.holdUntil = opts.holdMs ? now() + opts.holdMs : 0;
    S.returnTo = opts.returnTo || (interruptedLoops && interrupted !== name ? interrupted : 'idle');
    S.flip = SIDE_CLIPS.has(name) ? S.facing < 0 : false;
    return true;
  }

  function finishClip() {
    let target = S.returnTo || 'idle';
    if (target === 'walk' && !S.walk) target = 'idle';
    S.clipPriority = -1;
    if (!play(target, { force: true })) play('idle', { force: true });
    if (target === 'idle' || target === 'walk') {
      if (S.behavior) S.behavior.reset(1);
    }
  }

  function currentClip() {
    return CLIPS[S.clip] || CLIPS.idle;
  }

  function isOneShot() {
    return !currentClip().loop;
  }

  // -------------------------------------------------------------------------
  // speech
  // -------------------------------------------------------------------------
  function speak(text, ms = BUBBLE_MS) {
    if (!S.settings.speech) return;
    bubbleText.textContent = String(text).replace('{name}', S.manifest ? S.manifest.name : '桌寵');
    bubble.classList.remove('hidden');
    bubble.classList.add('visible');
    S.bubbleUntil = now() + ms;
  }

  function hideBubble() {
    bubble.classList.remove('visible');
    setTimeout(() => { if (now() > S.bubbleUntil) bubble.classList.add('hidden'); }, 180);
  }

  // -------------------------------------------------------------------------
  // movement
  // -------------------------------------------------------------------------
  function edgeLimits() {
    const minX = S.area.x - SIDE_PADDING + 8;
    const maxX = S.area.x + S.area.width - window.innerWidth + SIDE_PADDING - 8;
    return { minX, maxX: Math.max(minX, maxX) };
  }

  function nearEdge() {
    const { minX, maxX } = edgeLimits();
    if (S.pos.x <= minX + 4) return 'left';
    if (S.pos.x >= maxX - 4) return 'right';
    return null;
  }

  function walkTo(target, opts = {}) {
    if (S.dragging) return false;
    const { minX, maxX } = edgeLimits();
    const clamped = Math.min(Math.max(target, minX), maxX);
    if (Math.abs(clamped - S.pos.x) < 6) return false;
    S.walk = { target: clamped, dir: Math.sign(clamped - S.pos.x) || 1, run: !!opts.run, edge: !!opts.edge };
    S.facing = S.walk.dir;
    S.clipPriority = -1;
    play(opts.run ? 'run' : 'walk', { force: true, returnTo: 'idle' });
    return true;
  }

  function stopWalk() {
    S.walk = null;
    S.inertia = (S.facing || 1) * 26;
    play('idle', { force: true });
  }

  function randomWalk(minDist = 90) {
    if (!S.settings.wander) return false;
    const { minX, maxX } = edgeLimits();
    const dist = rand(minDist, minDist + 190) * S.scale;
    let dir = Math.random() < 0.5 ? -1 : 1;
    let target = S.pos.x + dir * dist;
    if (target > maxX || target < minX) {
      dir = -dir;
      target = S.pos.x + dir * dist;
    }
    return walkTo(Math.min(Math.max(target, minX), maxX), { run: Math.random() < 0.2 });
  }

  function walkToEdge() {
    if (!S.settings.edgeInteract) return false;
    const { minX, maxX } = edgeLimits();
    const goLeft = Math.random() < 0.5;
    return walkTo(goLeft ? minX : maxX, { edge: true });
  }

  async function peek(side) {
    if (!side) return false;
    if (!S.settings.edgeInteract) return false;
    play('peek', { force: true, holdMs: 2600 });
    speak(pick(LINES.peek), 1800);
    const ok = await API.peek(side, 2600);
    return ok;
  }

  // -------------------------------------------------------------------------
  // autonomous action entry points (called by Behavior)
  // -------------------------------------------------------------------------
  function auto(name) {
    if (!S.settings.autonomous || S.dragging || S.paused) return;
    S.lastAuto = name;
    switch (name) {
      case 'lookaround': play('lookaround', { holdMs: 3200, returnTo: 'idle' }); break;
      case 'happy': play('happy', { force: true }); break;
      case 'wave': play('wave', { force: true }); speak(pick(LINES.wave), 2000); break;
      case 'yawn': play('yawn', { force: true }); speak(pick(LINES.yawn), 2200); break;
      case 'stretch': play('stretch', { force: true }); break;
      case 'dance': play('dance', { holdMs: rand(4200, 6800) }); speak(pick(LINES.dance), 2400); break;
      case 'sit': play('sit', { holdMs: rand(5000, 9000) }); break;
      case 'sleep': play('sleep', { holdMs: rand(9000, 16000) }); speak(pick(LINES.sleep), 2400); break;
      case 'sleepdeep': play('sleepdeep', { holdMs: rand(15000, 26000) }); speak('Zzz…', 2400); break;
      case 'walk': randomWalk(); break;
      case 'walkToEdge': walkToEdge(); break;
      case 'peek': peek(nearEdge() || (Math.random() < 0.5 ? 'left' : 'right')); break;
      case 'sitedge': play('sitedge', { holdMs: rand(6000, 11000) }); break;
      case 'crouch': play('crouch', { force: true }); break;
      default: break;
    }
  }

  // -------------------------------------------------------------------------
  // interaction
  // -------------------------------------------------------------------------
  function wake() {
    S.lastInteract = now();
    if (S.idleResting) {
      S.idleResting = false;
      play('recover', { force: true, returnTo: 'idle' });
    }
    if (S.behavior) S.behavior.cancel();
  }

  function poke() {
    wake();
    play('happy', { force: true });
    speak(pick(LINES.poke));
    sfx('click');
  }

  /** Play a user-configured reaction ('happy' | 'wave' | 'dance' | 'none'). */
  function react(kind) {
    wake();
    S.clipPriority = -1;
    if (kind === 'happy') { poke(); return; }
    if (kind === 'wave') {
      play('wave', { force: true });
      speak(pick(LINES.wave));
      sfx('wave');
      return;
    }
    if (kind === 'dance') {
      play('dance', { force: true, holdMs: rand(4200, 6800) });
      speak(pick(LINES.dance), 2400);
      sfx('dance');
    }
  }

  // Report the current clip to the main process (Discord Rich Presence).
  // Only sends when the semantic state actually changes.
  let lastReport = { clip: '', interacting: false };
  function reportState() {
    const interacting = S.dragging || (now() - S.lastInteract) < 3500;
    if (S.clip === lastReport.clip && interacting === lastReport.interacting) return;
    lastReport = { clip: S.clip, interacting };
    try { API.reportState(lastReport); } catch (e) { /* older preload */ }
  }

  function faceCursor() {
    if (!S.settings.mouseLook || !S.cursor) return;
    const centerX = S.pos.x + window.innerWidth / 2;
    const next = S.cursor.x < centerX ? -1 : 1;
    if (next !== S.facing) {
      S.facing = next;
      if (SIDE_CLIPS.has(S.clip)) S.flip = next < 0;
    }
  }

  // Mouse following: deliberate, with a dead zone, hysteresis and a cooldown so
  // the pet does not jitter back and forth under the cursor.
  const FOLLOW_NEAR = 280;   // closer than this the pet stays put
  const FOLLOW_STOP = 130;   // stop this far before the cursor
  let followUntil = 0;

  function clampTarget(x) {
    const { minX, maxX } = edgeLimits();
    return Math.min(Math.max(x, minX), maxX);
  }

  function followMouseStep() {
    if (!S.settings.followMouse || S.dragging || S.paused || !S.cursor) return;
    const t = now();

    // pointer is on the pet: never walk out from under the cursor
    if (S.hovering) {
      if (S.walk && S.walk.follow) {
        S.walk = null;
        stopWalk();
        followUntil = t + 2500;
      }
      return;
    }

    const centerX = S.pos.x + window.innerWidth / 2;
    const dx = S.cursor.x - centerX;
    const dist = Math.abs(dx);
    const side = Math.sign(dx) || 1;
    const target = clampTarget(centerX + dx - side * FOLLOW_STOP);

    if (S.walk && S.walk.follow) {
      if (dist <= FOLLOW_STOP + 30) {
        S.walk = null;
        stopWalk();
        followUntil = t + 2400;
      } else if (Math.abs(target - S.walk.target) > 220) {
        S.walk.target = target;
        S.walk.dir = Math.sign(target - S.pos.x) || side;
        S.facing = S.walk.dir;
      }
      return;
    }

    const calm = S.clip === 'idle' || S.clip === 'lookaround' || S.clip === 'sit' || S.clip === 'sitedge';
    if (!calm || S.walk || t < followUntil) return;
    if (dist < FOLLOW_NEAR) return;
    if (walkTo(target, { run: dist > 820 })) {
      S.walk.follow = true;
      followUntil = t + 1600;
    }
  }

  // -------------------------------------------------------------------------
  // update
  // -------------------------------------------------------------------------
  function update(dt) {
    const t = now();
    S.clipT += dt;

    if (S.squash > 0) S.squash = Math.max(0, S.squash - dt * 1.6);
    if (S.settings.dragPhysics !== false && Math.abs(S.sway) > 0.001) {
      S.sway += S.swayV * dt;
      S.swayV -= S.sway * 90 * dt;
      S.sway *= 0.88;
      S.swayV *= 0.9;
    }

    // subtle "looking towards the cursor" lean
    const wantLook = (S.settings.mouseLook && S.cursor && !S.dragging)
      ? Math.max(-1, Math.min(1, (S.cursor.x - (S.pos.x + window.innerWidth / 2)) / 240)) * 5 * S.scale
      : 0;
    S.lookShift += (wantLook - S.lookShift) * Math.min(1, dt * 9);

    const clip = S.clip;

    if ((clip === 'walk' || clip === 'run') && S.walk) {
      const speed = (S.walk.run ? RUN_SPEED : WALK_SPEED) * S.scale * dt * S.walk.dir;
      S.pos.x += speed;
      const reached = S.walk.dir > 0 ? S.pos.x >= S.walk.target : S.pos.x <= S.walk.target;
      if (reached) {
        const wasEdge = S.walk.edge;
        S.pos.x = S.walk.target;
        const side = nearEdge();
        S.walk = null;
        if (wasEdge && side) {
          if (Math.random() < 0.5) peek(side);
          else play('sitedge', { holdMs: rand(5000, 9000) });
        } else {
          stopWalk();
        }
      }
      S.pos.y = S.groundY;
      applyPos();
    } else if (S.inertia && (clip === 'idle')) {
      S.pos.x += S.inertia * dt;
      S.inertia *= Math.max(0, 1 - dt * 6);
      const { minX, maxX } = edgeLimits();
      S.pos.x = Math.min(Math.max(S.pos.x, minX), maxX);
      applyPos();
    } else if (clip === 'fall') {
      S.vy += GRAVITY * dt;
      S.pos.y += S.vy * dt;
      if (S.pos.y >= S.groundY) {
        S.pos.y = S.groundY;
        if (S.vy > 900) {
          S.squash = Math.min(0.22, S.vy / 5200);
          S.vy *= -0.32;
        } else {
          S.vy = 0;
          play('recover', { force: true, returnTo: 'idle' });
          speak(pick(LINES.land), 1800);
        }
      }
      applyPos();
    } else if (clip === 'drag') {
      // position is driven by the main process while dragging
    } else {
      if (S.pos.y < S.groundY - 1 && !S.dragging) {
        S.vy = 0;
        play('fall', { force: true });
      }
    }

    // finish one-shot clips / held loops
    if (S.clip === clip) {
      if (S.holdUntil && t > S.holdUntil && !S.dragging) {
        S.holdUntil = 0;
        finishClip();
      } else if (isOneShot() && !S.dragging) {
        const key = S.char.resolve(clip, S.dir);
        if (key && S.char.finished(key, S.clipT)) finishClip();
      }
    }

    // idle awareness -> rest
    if (S.settings.idleDetect && !S.dragging && !S.idleResting) {
      const threshold = S.settings.idleSeconds * 1000;
      const restingClips = ['idle', 'lookaround', 'sitedge', 'walk'];
      if (S.idleSeconds * 1000 >= threshold && restingClips.includes(S.clip)) {
        S.idleResting = true;
        S.restStart = now();
        S.walk = null;
        const action = S.settings.idleAction || 'sleep';
        play(action, { force: true });
        if (action === 'sleep' || action === 'sleepdeep') speak(pick(LINES.sleep), 2400);
        if (action === 'yawn') speak(pick(LINES.yawn), 2000);
      }
    }

    // after a long nap (2 minutes of resting) drift into deep sleep
    if (S.settings.autoSleep && S.idleResting && S.clip === 'sleep'
        && now() - (S.restStart || now()) >= 120000) {
      play('sleepdeep', { force: true, holdMs: 0 });
      sfx('sleep');
    }

    // random blinking while idling
    if ((S.clip === 'idle' || S.clip === 'sit' || S.clip === 'sitedge') && S.blinkT < 0 && t > S.blinkAt) {
      S.blinkT = 0;
      S.blinkAt = t + rand(2600, 6500);
    }
    if (S.blinkT >= 0) {
      S.blinkT += dt;
      if (S.blinkT > 0.36) S.blinkT = -1;
    }

    if (S.bubbleUntil && t > S.bubbleUntil) {
      S.bubbleUntil = 0;
      hideBubble();
    }

    // autonomous behaviour
    if (S.behavior) {
      const canAct = S.settings.autonomous && !S.dragging && !S.idleResting && !S.walk
        && ['idle', 'lookaround', 'sit', 'sitedge'].includes(S.clip);
      S.behavior.update({
        canAct,
        wander: S.settings.wander,
        edgeInteract: S.settings.edgeInteract,
        nearEdge: !!nearEdge()
      });
    }
    if (S.settings.mouseLook) faceCursor();
    followMouseStep();
    reportState();
  }

  // -------------------------------------------------------------------------
  // rendering
  // -------------------------------------------------------------------------
  function clipKey() {
    let anim = S.clip;
    if (S.blinkT >= 0 && (S.clip === 'idle') && S.char.has('blink', 'front')) {
      return { key: 'blink/front', t: S.blinkT, flip: false };
    }
    if (S.clip === 'blink') return { key: S.char.resolve('blink', 'front'), t: S.clipT, flip: false };
    const dir = SIDE_CLIPS.has(anim) ? 'side' : 'front';
    const key = S.char.resolve(anim, dir);
    const flip = SIDE_CLIPS.has(anim) ? S.facing < 0 : false;
    return { key, t: S.clipT, flip };
  }

  function updateHit(key, t) {
    if (key === hitKey) return;
    hitKey = key;
    const s = S.char.sheets.get(key);
    if (!s) return;
    const f = S.char.frameIndex(key, t);
    hitCtx.clearRect(0, 0, hitCanvas.width, hitCanvas.height);
    hitCtx.drawImage(s.img, f * s.cw, 0, s.cw, s.ch, 0, 0, hitCanvas.width, hitCanvas.height);
  }

  function draw() {
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.clearRect(0, 0, S.cssW, S.cssH);
    ctx.imageSmoothingEnabled = false;
    if (Math.abs(S.lookShift) > 0.05) ctx.translate(S.lookShift, 0);

    const airborne = S.clip === 'drag' || S.clip === 'fall';
    if (!airborne) {
      const ax = S.manifest.anchor.x * S.scale;
      const rw = Math.max(7, S.cssW * 0.17);
      ctx.beginPath();
      ctx.ellipse(ax, S.cssH - 1.5 * S.scale, rw, Math.max(2, 2.6 * S.scale), 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40, 26, 26, 0.22)';
      ctx.fill();
    }

    const { key, t, flip } = clipKey();
    if (!key) return;
    const ax = S.manifest.anchor.x * S.scale;
    ctx.save();
    ctx.translate(ax, S.cssH);
    if (Math.abs(S.sway) > 0.001) ctx.rotate(S.sway);
    const sq = S.squash;
    if (sq > 0.001) ctx.scale(1 + sq * 0.75, 1 - sq);
    ctx.translate(-ax, -S.cssH);
    S.char.draw(ctx, key, t, S.cssW, S.cssH, flip);
    ctx.restore();
    updateHit(key, t);

    if (S.dev) {
      debugEl.dataset.info =
        `${S.clip} p${S.clipPriority} ${key}\n` +
        `pos ${Math.round(S.pos.x)},${Math.round(S.pos.y)} idle ${S.idleSeconds}s fps ${S.fps.toFixed(0)}\n` +
        `displays ${S.displays.length} edge ${nearEdge() || '-'} auto ${S.lastAuto || '-'}`;
    }
  }

  let fpsAcc = 0;
  let fpsCount = 0;

  function loop(ts) {
    if (S.paused) { S.rafId = 0; return; }
    const dt = Math.min(0.05, (ts - S.lastTs) / 1000 || 0.016);
    S.lastTs = ts;
    const instant = 1 / Math.max(dt, 1e-3);
    S.fps = S.fps ? S.fps * 0.9 + instant * 0.1 : instant;
    fpsAcc += instant; fpsCount++;

    update(dt * (S.settings.animSpeed || 1));
    const cap = Math.max(10, Math.min(S.settings.animFps || 30, S.settings.lowPowerMode ? 15 : 60));
    if (ts - S.lastDraw >= 1000 / cap - 1) {
      S.lastDraw = ts;
      draw();
    }
    S.rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (S.rafId) return;
    S.paused = false;
    S.lastTs = performance.now();
    S.rafId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    S.paused = true;
    if (S.rafId) cancelAnimationFrame(S.rafId);
    S.rafId = 0;
  }

  // -------------------------------------------------------------------------
  // hit testing / mouse
  // -------------------------------------------------------------------------
  const HIT_RADIUS = 2;   // sprite pixels: clicks on the outline / thin limbs still count
  const HIT_ALPHA = 8;

  // Highest alpha inside a small square around (x, y) in sprite space.
  function alphaNear(x, y) {
    const w = hitCanvas.width;
    const h = hitCanvas.height;
    const x0 = Math.max(0, Math.min(w - 1, x - HIT_RADIUS));
    const y0 = Math.max(0, Math.min(h - 1, y - HIT_RADIUS));
    const x1 = Math.max(0, Math.min(w, x + HIT_RADIUS + 1));
    const y1 = Math.max(0, Math.min(h, y + HIT_RADIUS + 1));
    if (x1 <= x0 || y1 <= y0) return 0;
    try {
      const data = hitCtx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      let max = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > max) max = data[i];
      return max;
    } catch (e) {
      return 255;
    }
  }

  // (x, y) are viewport coordinates: client coordinates for mouse events and
  // "cursor screen position - window position" for the pushed cursor.
  function hitAtLocal(x, y) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const lx = x - r.left;
    const ly = y - r.top;
    if (lx < 0 || ly < 0 || lx >= r.width || ly >= r.height) return false;
    const px = Math.floor((lx / r.width) * hitCanvas.width);
    const py = Math.floor((ly / r.height) * hitCanvas.height);
    return alphaNear(px, py) > HIT_ALPHA;
  }

  function isOnPet(clientX, clientY) {
    return hitAtLocal(clientX, clientY);
  }

  function isOverBubble(clientX, clientY) {
    if (bubble.classList.contains('hidden') || !bubble.classList.contains('visible')) return false;
    const r = bubble.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  function setHover(over) {
    S.hovering = over;
    const ignore = !over;
    if (ignore !== lastIgnore) {
      lastIgnore = ignore;
      API.ignoreMouse(ignore);
    }
  }

  function updateIgnore(e) {
    if (!S.settings.clickThrough || S.dragging) return;
    setHover(isOnPet(e.clientX, e.clientY) || isOverBubble(e.clientX, e.clientY));
  }

  // Main process pushes the cursor position ~20x/s.  This keeps the
  // click-through state correct even when no mousemove is generated (pet walks
  // under a still cursor, window moved, click-through just toggled).
  function updateIgnoreFromCursor(p) {
    if (!p) return;
    if (S.settings.mouseLook || S.settings.followMouse) S.cursor = { x: p.screenX, y: p.screenY };
    if (!S.settings.clickThrough) return;
    if (S.dragging || p.dragging) { setHover(true); return; }
    if (!p.inside) { setHover(false); return; }
    setHover(hitAtLocal(p.x, p.y) || isOverBubble(p.x, p.y));
  }

  function setupInput() {
    window.addEventListener('mousemove', updateIgnore);
    API.on('pet:cursor', updateIgnoreFromCursor);

    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (S.dragging) return;
      if (!isOnPet(e.clientX, e.clientY)) return;
      e.preventDefault();
      S.dragging = true;
      S.walk = null;
      S.inertia = 0;
      wake();
      S.clipPriority = -1;
      play('drag', { force: true });
      if (Math.random() < 0.4) speak(pick(LINES.drag), 2000);
      API.dragStart();
    });

    window.addEventListener('mouseup', () => {
      if (!S.dragging) return;
      S.dragging = false;
      API.dragEnd();
    });

    window.addEventListener('dblclick', (e) => {
      if (!isOnPet(e.clientX, e.clientY)) return;
      react(S.settings.doubleClickAction || 'wave');
    });

    window.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (isOnPet(e.clientX, e.clientY)) API.contextMenu();
    });

    window.addEventListener('blur', () => {
      if (S.dragging) { S.dragging = false; API.dragEnd(); }
    });
  }

  // -------------------------------------------------------------------------
  // boot
  // -------------------------------------------------------------------------
  async function useCharacter(id) {
    const manifest = S.chars.find((c) => c.id === id) || S.chars[0];
    if (!manifest) return;
    const ch = new Character(manifest, API);
    await ch.load();
    S.manifest = manifest;
    S.char = ch;
    S.scale = S.settings.scale || 1;
    layout();
    S.pos.y = S.groundY;
    S.clipPriority = -1;
    play('idle', { force: true });
    applyPos(true);
  }

  function applySettings(next) {
    const prevScale = S.settings.scale;
    const prevCap = S.settings.animFps;
    S.settings = { ...S.settings, ...next };
    if (next.scale !== undefined && next.scale !== prevScale) {
      S.scale = next.scale;
      layout();
      S.pos.y = S.groundY;
      applyPos(true);
    }
    if (next.animFps !== undefined && next.animFps !== prevCap) S.lastDraw = 0;
    if (next.lowPowerMode !== undefined) layout();
  }

  async function boot() {
    const payload = await API.init();
    S.settings = payload.settings;
    S.chars = payload.characters;
    S.displays = payload.displays || [];
    S.dev = !!payload.dev;
    if (S.dev) debugEl.classList.remove('hidden');
    S.pos = { x: payload.bounds.x, y: payload.bounds.y };
    S.area = await API.workArea();
    S.awareness = payload.awareness;
    S.idleSeconds = payload.awareness ? payload.awareness.idleSeconds : 0;
    await useCharacter(payload.settings.characterId);
    S.behavior = new Behavior({
      get settings() { return S.settings; },
      auto
    });
    S.behavior.reset(1.4);
    setupInput();
    S.ready = true;
    S.lastInteract = now();
    S.blinkAt = now() + rand(1500, 3500);
    if (S.manifest) setTimeout(() => speak(pick(LINES.greet)), 700);
    startLoop();

    // cursor polling is only needed for the "look / follow the mouse" feature
    setInterval(async () => {
      if (S.paused || (!S.settings.followMouse && !S.settings.mouseLook)) return;
      try { S.cursor = await API.cursor(); } catch (e) { /* ignore */ }
    }, 250);
  }

  // -------------------------------------------------------------------------
  // main-process events
  // -------------------------------------------------------------------------
  API.on('pet:dragEnd', (info) => {
    // Main process may end the drag itself (button released while the cursor
    // was outside the window); make sure the renderer never stays "dragging".
    S.dragging = false;
    S.pos = { x: info.x, y: info.y };
    S.sent = { x: info.x, y: info.y };
    syncArea(info.area);
    S.swayV = 0;
    if (info.moved < 6) {
      react(S.settings.clickAction || 'happy');
    } else if (S.settings.dragPhysics !== false && S.pos.y < S.groundY - 2) {
      S.vy = 0;
      S.clipPriority = -1;
      play('fall', { force: true });
    } else {
      S.pos.y = S.groundY;
      applyPos(true);
      S.squash = 0.12;
      S.clipPriority = -1;
      play('recover', { force: true, returnTo: 'idle' });
      speak(pick(LINES.land), 1800);
      sfx('land');
    }
  });

  API.on('pet:character', async (payload) => {
    S.settings = payload.settings;
    S.chars = payload.characters;
    await useCharacter(payload.settings.characterId);
    speak(`我是${S.manifest.name}！`);
  });

  API.on('pet:layout', (payload) => {
    applySettings(payload.settings);
  });

  API.on('pet:settings', (payload) => {
    applySettings(payload.settings);
  });

  API.on('pet:awareness', (a) => {
    if (!a) return;
    S.awareness = a;
    S.idleSeconds = a.idleSeconds;
    if (a.idleSeconds < 3 && S.idleResting) {
      S.idleResting = false;
      S.clipPriority = -1;
      play('recover', { force: true, returnTo: 'idle' });
    }
  });

  API.on('pet:displays', (list) => { S.displays = list || []; });

  API.on('pet:reposition', (info) => {
    S.pos = { x: info.bounds.x, y: info.bounds.y };
    S.sent = { x: info.bounds.x, y: info.bounds.y };
    syncArea(info.area);
    if (info.displays) S.displays = info.displays;
  });

  API.on('pet:pause', () => stopLoop());
  API.on('pet:resume', () => {
    if (!S.ready) return;
    startLoop();
  });

  API.on('pet:sfx', (name) => { if (S.ready) sfx(name); });

  API.on('pet:action', (action) => {
    if (!S.ready) return;
    S.clipPriority = -1;
    switch (action) {
      case 'wave': wake(); play('wave', { force: true }); speak(pick(LINES.wave)); break;
      case 'happy': poke(); break;
      case 'sleep': play('sleep', { force: true }); speak(pick(LINES.sleep)); break;
      case 'sleepdeep': play('sleepdeep', { force: true }); speak('Zzz…'); break;
      case 'sit': play('sit', { force: true }); break;
      case 'dance': wake(); play('dance', { holdMs: 6000 }); speak(pick(LINES.dance)); break;
      case 'run': wake(); randomWalk(160); break;
      case 'crouch': play('crouch', { force: true }); break;
      case 'yawn': play('yawn', { force: true }); speak(pick(LINES.yawn)); break;
      case 'lookaround': play('lookaround', { holdMs: 3600 }); break;
      case 'stretch': play('stretch', { force: true }); break;
      case 'fall': S.pos.y = S.groundY - 160; S.vy = 0; play('fall', { force: true }); break;
      case 'recover': play('recover', { force: true, returnTo: 'idle' }); break;
      case 'peek': peek(nearEdge() || 'left'); break;
      case 'sitedge': play('sitedge', { holdMs: 8000 }); break;
      case 'speak': wake(); speak(pick(LINES.poke)); break;
      case 'wake': wake(); break;
      case 'walk': wake(); randomWalk(); break;
      case 'ground':
        S.vy = 0;
        if (S.pos.y < S.groundY - 2) play('fall', { force: true });
        else { S.pos.y = S.groundY; applyPos(true); }
        break;
      default:
        if (action.startsWith('hold:')) {
          S.clipPriority = -1;
          play(action.slice(5), { force: true, holdMs: 1e9 });
        }
        break;
    }
  });

  window.addEventListener('resize', () => {
    if (!S.manifest) return;
    S.groundY = S.area.y + S.area.height - (S.cssH + BUBBLE_SPACE);
  });

  window.addEventListener('error', (e) => console.error('renderer error:', e.message, e.filename, e.lineno));
  window.addEventListener('unhandledrejection', (e) => console.error('renderer rejection:', e.reason));

  window.__pet = { S, play, auto, walkTo, peek, edgeLimits, sfx, react };   // debug / test hook
  boot().catch((err) => console.error('pet boot failed', err));
})();
