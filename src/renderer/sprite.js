'use strict';

/** One character pack: sprite sheets + clip metadata + a tiny frame player. */
class Character {
  constructor(manifest, api) {
    this.m = manifest;
    this.api = api;
    this.sheets = new Map();   // "idle/front" -> {img, frames, fps, loop, cw, ch}
    this.ready = false;
  }

  async load() {
    const base = (this.m.dir || '').replace(/\\/g, '/');
    const entries = Object.entries(this.m.clips || {});
    await Promise.all(entries.map(([key, clip]) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        this.sheets.set(key, {
          img,
          frames: clip.frames,
          fps: clip.fps || 8,
          loop: clip.loop !== false,
          cw: this.m.cell.w,
          ch: this.m.cell.h
        });
        resolve();
      };
      img.onerror = () => { console.warn('missing sheet', key, clip.sheet); resolve(); };
      Promise.resolve(this.api.loadImage(`${base}/${clip.sheet}`))
        .then((url) => { img.src = url; })
        .catch((err) => { console.warn('load failed', key, err); resolve(); });
    })));
    this.ready = true;
    return this;
  }

  /** Resolve a clip with graceful fallbacks: anim/dir -> anim/front -> idle/front. */
  resolve(anim, dir) {
    for (const key of [`${anim}/${dir}`, `${anim}/front`, `${anim}/side`, 'idle/front']) {
      if (this.sheets.has(key)) return key;
    }
    return null;
  }

  has(anim, dir) {
    return this.sheets.has(`${anim}/${dir}`);
  }

  frameIndex(key, timeSec) {
    const s = this.sheets.get(key);
    if (!s) return 0;
    const raw = Math.floor(timeSec * s.fps);
    return s.loop ? ((raw % s.frames) + s.frames) % s.frames : Math.min(raw, s.frames - 1);
  }

  finished(key, timeSec) {
    const s = this.sheets.get(key);
    if (!s || s.loop) return false;
    return timeSec * s.fps >= s.frames;
  }

  draw(ctx, key, timeSec, w, h, flip) {
    const s = this.sheets.get(key);
    if (!s) return;
    const f = this.frameIndex(key, timeSec);
    ctx.save();
    if (flip) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(s.img, f * s.cw, 0, s.cw, s.ch, 0, 0, w, h);
    ctx.restore();
  }
}

window.Character = Character;
