'use strict';

/**
 * Desktop Awareness Service.
 *
 * A single, small background service that knows just enough about the desktop
 * to let the pet behave politely:
 *
 *   fullscreen  - a foreground window covers a whole monitor (games, videos,
 *                 presentations) -> the pet steps out of the way
 *   foreground  - executable name of the foreground app (never the title)
 *   locked      - Windows session is locked
 *   suspended   - the machine went to sleep
 *   idle        - seconds since the last mouse/keyboard activity
 *                 (powerMonitor.getSystemIdleTime, no key logging)
 *   displays    - monitor count / layout / DPI, kept in sync with hot-plug
 *
 * Design rules
 * ------------
 * - One 1 s timer, paused while the session is locked or the machine sleeps.
 *   No high-frequency polling, no per-window hooks.
 * - Read-only: window rectangles and process names only. No titles, no
 *   keystrokes, no screenshots, no network.
 * - `simulate()` lets the test-suite drive every state without needing a real
 *   game / lock screen.
 */

const { EventEmitter } = require('events');
const path = require('path');
const { powerMonitor, screen } = require('electron');
const winapi = require('./winapi');

const POLL_MS = 1000;

class Awareness extends EventEmitter {
  constructor(options = {}) {
    super();
    this.pollMs = options.pollMs || POLL_MS;
    this.selfNames = new Set(
      [path.basename(process.execPath).toLowerCase(), 'electron.exe'].concat(options.selfNames || [])
    );
    this.running = false;
    this.timer = null;
    this.bound = {};
    this.lastSignature = '';
    this.lastIdleBucket = -1;
    this.sim = { fullscreen: null, locked: null, suspended: null, idleSeconds: null, foreground: null };
    this.state = {
      fullscreen: false,
      fullscreenApp: null,
      foreground: null,
      locked: false,
      suspended: false,
      idleSeconds: 0,
      displays: []
    };
    this.stats = { polls: 0, lastPollMs: 0 };
  }

  // -------------------------------------------------------------------------
  start() {
    if (this.running) return this;
    this.running = true;
    this.refreshDisplays(true);

    this.bound.lock = () => this.setLocked(true);
    this.bound.unlock = () => this.setLocked(false);
    this.bound.suspend = () => this.setSuspended(true);
    this.bound.resume = () => this.setSuspended(false);
    this.bound.active = () => this.poll();
    this.bound.displays = () => this.refreshDisplays();

    powerMonitor.on('lock-screen', this.bound.lock);
    powerMonitor.on('unlock-screen', this.bound.unlock);
    powerMonitor.on('suspend', this.bound.suspend);
    powerMonitor.on('resume', this.bound.resume);
    powerMonitor.on('user-did-become-active', this.bound.active);
    screen.on('display-added', this.bound.displays);
    screen.on('display-removed', this.bound.displays);
    screen.on('display-metrics-changed', this.bound.displays);

    this.poll();
    this.timer = setInterval(() => this.poll(), this.pollMs);
    return this;
  }

  stop() {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    powerMonitor.removeListener('lock-screen', this.bound.lock);
    powerMonitor.removeListener('unlock-screen', this.bound.unlock);
    powerMonitor.removeListener('suspend', this.bound.suspend);
    powerMonitor.removeListener('resume', this.bound.resume);
    powerMonitor.removeListener('user-did-become-active', this.bound.active);
    screen.removeListener('display-added', this.bound.displays);
    screen.removeListener('display-removed', this.bound.displays);
    screen.removeListener('display-metrics-changed', this.bound.displays);
    this.removeAllListeners();
  }

  // -------------------------------------------------------------------------
  setLocked(value) {
    if (this.sim.locked !== null) value = this.sim.locked;
    if (this.state.locked === value) return;
    this.state.locked = value;
    this.emitChange(['lock']);
    this.poll();
  }

  setSuspended(value) {
    if (this.sim.suspended !== null) value = this.sim.suspended;
    if (this.state.suspended === value) return;
    this.state.suspended = value;
    this.emitChange(['suspend']);
    if (!value) this.poll();
  }

  refreshDisplays(initial = false) {
    const displays = screen.getAllDisplays().map((d) => ({
      id: d.id,
      label: d.label || '',
      bounds: { ...d.bounds },
      workArea: { ...d.workArea },
      scaleFactor: d.scaleFactor,
      primary: d.id === screen.getPrimaryDisplay().id
    }));
    const signature = JSON.stringify(displays);
    if (signature === JSON.stringify(this.state.displays)) return;
    this.state.displays = displays;
    this.emit('displays', displays);
    if (!initial) this.emitChange(['displays']);
  }

  // -------------------------------------------------------------------------
  poll() {
    if (!this.running) return;
    const t0 = Date.now();
    this.stats.polls++;
    const reasons = [];

    if (!this.state.locked && !this.state.suspended) {
      let fg = null;
      if (this.sim.foreground !== null) {
        fg = this.sim.foreground;
      } else if (winapi.available) {
        fg = winapi.foreground();
      }
      const exe = fg && fg.exe ? fg.exe : null;
      const isSelf = exe ? this.selfNames.has(exe) : false;
      const foreground = exe && !isSelf ? { exe, cls: fg.cls || '' } : null;
      // a simulated fullscreen flag always wins over the real window probe
      const fullscreen = this.sim.fullscreen !== null
        ? !!this.sim.fullscreen
        : !!(fg && fg.fullscreen && !isSelf);
      const fullscreenApp = fullscreen ? (exe || 'simulated.exe') : null;

      const prevFg = this.state.foreground ? this.state.foreground.exe : null;
      if (prevFg !== (foreground ? foreground.exe : null)) reasons.push('foreground');
      if (this.state.fullscreen !== fullscreen) reasons.push('fullscreen');
      this.state.foreground = foreground;
      this.state.fullscreen = fullscreen;
      this.state.fullscreenApp = fullscreenApp;
    } else {
      this.state.fullscreen = false;
      this.state.fullscreenApp = null;
    }

    let idle = 0;
    try {
      idle = this.sim.idleSeconds !== null ? this.sim.idleSeconds : powerMonitor.getSystemIdleTime();
    } catch (err) {
      idle = 0;
    }
    const bucket = Math.floor(idle / 5);
    if (bucket !== this.lastIdleBucket) {
      this.lastIdleBucket = bucket;
      reasons.push('idle');
    }
    this.state.idleSeconds = idle;

    this.stats.lastPollMs = Date.now() - t0;
    if (reasons.length) this.emitChange(reasons);
  }

  emitChange(reasons) {
    const signature = [
      this.state.fullscreen,
      this.state.fullscreenApp,
      this.state.foreground ? this.state.foreground.exe : '',
      this.state.locked,
      this.state.suspended,
      Math.floor(this.state.idleSeconds)
    ].join('|');
    const important = reasons.some((r) => r !== 'idle');
    if (signature === this.lastSignature && !important) {
      this.emit('idle', this.state.idleSeconds);
      return;
    }
    this.lastSignature = signature;
    this.emit('change', { reasons, state: this.snapshot() });
  }

  snapshot() {
    return {
      fullscreen: this.state.fullscreen,
      fullscreenApp: this.state.fullscreenApp,
      foreground: this.state.foreground,
      locked: this.state.locked,
      suspended: this.state.suspended,
      idleSeconds: this.state.idleSeconds,
      displays: this.state.displays,
      native: winapi.available
    };
  }

  // -------------------------------------------------------------------------
  // test hooks: force any state without a real fullscreen app / lock screen
  simulate(patch = {}) {
    for (const key of ['fullscreen', 'locked', 'suspended', 'idleSeconds', 'foreground']) {
      if (key in patch) this.sim[key] = patch[key];
    }
    if ('fullscreen' in patch) {
      this.state.fullscreen = !!patch.fullscreen;
      this.state.fullscreenApp = patch.fullscreen ? 'simulated.exe' : null;
    }
    if ('locked' in patch) this.state.locked = !!patch.locked;
    if ('suspended' in patch) this.state.suspended = !!patch.suspended;
    this.poll();
    this.emitChange(['simulated']);
    return this.snapshot();
  }

  resetSimulation() {
    this.sim = { fullscreen: null, locked: null, suspended: null, idleSeconds: null, foreground: null };
    this.poll();
    this.emitChange(['simulated']);
  }
}

module.exports = { Awareness };
