'use strict';

/**
 * Discord Rich Presence over the local RPC transport.
 *
 * Why this instead of a library?
 * ------------------------------
 * The old `discord-rpc` package is deprecated, and the official Discord Social
 * SDK ships C / C++ / C# / Unity bindings only - there is no JavaScript build.
 * Discord's documentation explicitly supports "Rich Presence without
 * authentication": the app talks to the running Discord desktop client over
 * its local IPC socket (`\\.\pipe\discord-ipc-N` on Windows), no OAuth, no bot
 * token, no password.  That is exactly the transport the Social SDK uses
 * internally, so this module implements the small, documented frame protocol
 * itself instead of depending on the retired package.
 *
 * Protocol (https://discord.com/developers/docs/topics/rpc):
 *   frame = int32 op | int32 length | JSON payload   (little endian)
 *   op 0 HANDSHAKE {v:1, client_id}   op 1 FRAME {cmd, args, nonce}
 *   op 2 CLOSE   op 3 PING   op 4 PONG
 *   SET_ACTIVITY {pid, activity}      activity:null clears the presence
 *
 * Privacy: only the application id, a fixed set of strings, asset keys and the
 * process id are sent.  No account credentials, no friend or message data.
 */

const net = require('net');
const { EventEmitter } = require('events');

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

const PIPE_PREFIX = '\\\\.\\pipe\\discord-ipc-';
const PIPE_COUNT = 10;

const HANDSHAKE_TIMEOUT_MS = 8000;
const MIN_UPDATE_MS = 15000; // never spam Discord: at most one update / 15 s
const RETRY_STEPS_MS = [3000, 5000, 10000, 20000, 30000];

// ---------------------------------------------------------------------------
// pet state -> presence text
// ---------------------------------------------------------------------------
const DETAILS = '陪伴你的桌面小夥伴';

const MOODS = {
  idle: { details: DETAILS, state: '正在桌面休息' },
  walk: { details: DETAILS, state: '正在桌面散步' },
  sleep: { details: DETAILS, state: '正在睡覺' },
  happy: { details: DETAILS, state: '心情很好' },
  dance: { details: DETAILS, state: '正在跳舞' },
  interaction: { details: DETAILS, state: '正在和主人互動' }
};

/**
 * Map a sprite clip + "user is interacting" flag to one of the six moods.
 * Kept pure so the test-suite can check it without Discord.
 */
function moodFor(clip, interacting) {
  const c = String(clip || 'idle');
  if (c === 'drag' || c === 'fall' || c === 'recover') return 'interaction';
  if (interacting && (c === 'wave' || c === 'peek')) return 'interaction';
  switch (c) {
    case 'walk':
    case 'run':
      return 'walk';
    case 'sleep':
    case 'sleepdeep':
      return 'sleep';
    case 'happy':
      return 'happy';
    case 'dance':
      return 'dance';
    default:
      return 'idle';
  }
}

function buildActivity(mood, opts = {}) {
  const m = MOODS[mood] || MOODS.idle;
  const activity = {
    details: opts.details || m.details,
    state: opts.state || m.state,
    instance: false,
    assets: {
      large_image: opts.largeImage || 'amon_pet',
      large_text: opts.largeText || 'Amon Desktop Pet',
    }
  };
  // an empty key hides the badge instead of sending an invalid asset
  if (opts.smallImage !== '') {
    activity.assets.small_image = opts.smallImage || 'amon_icon';
    activity.assets.small_text = opts.smallText || 'Amon';
  }
  if (opts.showElapsed !== false && opts.startedAt) {
    activity.timestamps = { start: Math.round(opts.startedAt) };
  }
  return activity;
}

// ---------------------------------------------------------------------------
// client
// ---------------------------------------------------------------------------
class DiscordRPC extends EventEmitter {
  constructor(options = {}) {
    super();
    // test hook: only try this pipe index (default: scan 0..9 like Discord)
    this.pipeIndex = Number.isInteger(options.pipeIndex) ? options.pipeIndex : null;
    this.appId = '';
    this.enabled = false;
    this.autoConnect = false;

    this.socket = null;
    this.connecting = false;
    this.buffer = Buffer.alloc(0);
    this.connected = false;
    this.phase = 'off'; // off | disabled | connecting | connected | error
    this.error = null;
    this.user = null;

    this.startedAt = null;
    this.current = null;
    this.pending = null;
    this.pendingTimer = null;
    this.lastSent = 0;
    this.updates = 0;

    this.retryIndex = 0;
    this.retryTimer = null;
    this.handshakeTimer = null;
    this.destroyed = false;
  }

  // -------------------------------------------------------------- lifecycle
  configure({ appId, enabled, autoConnect }) {
    const nextId = String(appId || '').trim();
    const nextEnabled = !!enabled && !!nextId;
    const idChanged = nextId !== this.appId;

    this.appId = nextId;
    this.autoConnect = !!autoConnect;

    if (!nextEnabled) {
      this.enabled = false;
      this.disable();
      return;
    }

    const wasEnabled = this.enabled;
    this.enabled = true;
    this.phase = this.connected ? 'connected' : 'connecting';

    if (!wasEnabled || idChanged) {
      this.disconnect({ clear: wasEnabled && idChanged });
      if (this.autoConnect) this.connect();
      else this.phase = 'off';
    }
  }

  /** Turn the integration off: clear the presence and drop the socket. */
  disable() {
    this.enabled = false;
    this.clearRetry();
    if (this.connected) this.clear();
    this.disconnect({ clear: false });
    this.phase = 'disabled';
    this.error = null;
    this.emitStatus();
  }

  connect() {
    if (this.destroyed || !this.enabled || !this.appId) return;
    if (this.connected || this.socket || this.connecting) return;
    this.clearRetry();
    this.phase = 'connecting';
    this.error = null;
    this.emitStatus();
    this.tryPipe(this.pipeIndex === null ? 0 : this.pipeIndex);
  }

  tryPipe(index) {
    if (this.destroyed || !this.enabled) return;
    const last = this.pipeIndex === null ? PIPE_COUNT : this.pipeIndex + 1;
    if (index >= last) {
      this.connecting = false;
      this.fail('找不到執行中的 Discord（請先開啟 Discord 桌面版）');
      return;
    }
    this.connecting = true;
    const socket = net.connect(PIPE_PREFIX + index);
    let opened = false;

    socket.once('connect', () => {
      opened = true;
      this.socket = socket;
      this.buffer = Buffer.alloc(0);
      this.send(OP_HANDSHAKE, { v: 1, client_id: this.appId });
      this.handshakeTimer = setTimeout(() => {
        this.fail('Discord 沒有回應握手');
        this.disconnect({ clear: false });
      }, HANDSHAKE_TIMEOUT_MS);
    });

    socket.once('error', (err) => {
      if (!opened) {
        socket.removeAllListeners();
        socket.destroy();
        this.tryPipe(index + 1);
      } else {
        this.error = err.message;
        this.emitStatus();
      }
    });

    socket.on('data', (chunk) => this.onData(chunk));

    socket.on('close', () => {
      const wasCurrent = socket === this.socket;
      const wasConnected = this.connected;
      if (wasCurrent || wasConnected) this.connecting = false;
      this.connected = false;
      this.user = null;
      this.socket = null;
      this.buffer = Buffer.alloc(0);
      this.clearHandshake();
      if (wasConnected) {
        this.phase = this.enabled ? 'error' : 'off';
        this.error = this.enabled ? '與 Discord 的連線已中斷' : null;
        this.emit('disconnected');
        this.emitStatus();
      }
      // only retry for the pipe we were actually using; the 0..9 scan handles
      // its own failed attempts and must not arm a parallel retry timer.
      if ((wasConnected || wasCurrent) && this.enabled && this.autoConnect && !this.destroyed) {
        this.scheduleRetry();
      }
    });
  }

  fail(message) {
    this.phase = 'error';
    this.error = message;
    this.emitStatus();
    if (this.enabled && this.autoConnect && !this.destroyed) this.scheduleRetry();
  }

  scheduleRetry() {
    if (this.retryTimer || this.destroyed || !this.enabled) return;
    const wait = RETRY_STEPS_MS[Math.min(this.retryIndex, RETRY_STEPS_MS.length - 1)];
    this.retryIndex++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.enabled || this.destroyed) return;
      if (this.connected || this.socket) return;
      this.phase = 'connecting';
      this.emitStatus();
      this.tryPipe(this.pipeIndex === null ? 0 : this.pipeIndex);
    }, wait);
    this.emitStatus();
  }

  clearRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  clearHandshake() {
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
    this.handshakeTimer = null;
  }

  disconnect({ clear = true } = {}) {
    this.clearHandshake();
    if (clear && this.connected) this.clear();
    const socket = this.socket;
    this.socket = null;
    this.connected = false;
    if (socket) {
      try { socket.end(); socket.destroy(); } catch (e) { /* already gone */ }
    }
    if (this.phase !== 'disabled') this.phase = this.enabled ? 'connecting' : 'off';
    this.emitStatus();
  }

  // ------------------------------------------------------------------ frames
  send(op, data) {
    const socket = this.socket;
    if (!socket || socket.destroyed) return false;
    const body = Buffer.from(JSON.stringify(data), 'utf8');
    const header = Buffer.alloc(8);
    header.writeInt32LE(op, 0);
    header.writeInt32LE(body.length, 4);
    try {
      socket.write(Buffer.concat([header, body]));
      return true;
    } catch (e) {
      this.error = e.message;
      return false;
    }
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 8) {
      const op = this.buffer.readInt32LE(0);
      const len = this.buffer.readInt32LE(4);
      if (len < 0 || len > 4 * 1024 * 1024) {
        this.disconnect({ clear: false });
        return;
      }
      if (this.buffer.length < 8 + len) return;
      const body = this.buffer.subarray(8, 8 + len).toString('utf8');
      this.buffer = this.buffer.subarray(8 + len);
      this.handleFrame(op, body);
    }
  }

  handleFrame(op, body) {
    if (op === OP_PING) {
      this.send(OP_PONG, body ? JSON.parse(body) : {});
      return;
    }
    if (op !== OP_FRAME) return;

    let msg;
    try { msg = JSON.parse(body); } catch (e) { return; }

    if (msg.evt === 'READY') {
      this.clearHandshake();
      this.connecting = false;
      this.connected = true;
      this.phase = 'connected';
      this.error = null;
      this.retryIndex = 0;
      this.user = msg.data && msg.data.user ? msg.data.user : null;
      if (!this.startedAt) this.startedAt = Date.now();
      this.emit('connected', this.user);
      this.emitStatus();
      // push whatever state we have right away
      if (this.pending) {
        const activity = this.pending;
        this.pending = null;
        this.setActivity(activity, { force: true });
      }
      return;
    }

    if (msg.evt === 'ERROR') {
      const text = (msg.data && msg.data.message) || 'Discord 回報錯誤';
      this.error = text;
      this.emit('rpcError', text);
      this.emitStatus();
    }
  }

  // ---------------------------------------------------------------- activity
  setActivity(activity, { force = false } = {}) {
    if (!this.enabled) return false;
    if (!this.connected) {
      this.pending = activity;
      return false;
    }
    const now = Date.now();
    const wait = MIN_UPDATE_MS - (now - this.lastSent);
    if (!force && wait > 0) {
      this.pending = activity;
      if (!this.pendingTimer) {
        this.pendingTimer = setTimeout(() => {
          this.pendingTimer = null;
          const next = this.pending;
          this.pending = null;
          if (next) this.setActivity(next, { force: true });
        }, wait);
      }
      return true;
    }
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    this.pending = null;
    this.send(OP_FRAME, {
      cmd: 'SET_ACTIVITY',
      args: { pid: process.pid, activity },
      nonce: makeNonce()
    });
    this.current = activity;
    this.lastSent = now;
    this.updates++;
    this.emitStatus();
    return true;
  }

  clear() {
    if (!this.connected) {
      this.current = null;
      this.pending = null;
      return;
    }
    this.send(OP_FRAME, {
      cmd: 'SET_ACTIVITY',
      args: { pid: process.pid, activity: null },
      nonce: makeNonce()
    });
    this.current = null;
    this.pending = null;
    this.lastSent = Date.now();
    this.emitStatus();
  }

  /** Resolve once connected (or fail after `timeout`). Used by the test button. */
  waitForConnection(timeout = 10000) {
    if (this.connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (ok) => {
        clearTimeout(timer);
        this.removeListener('connected', onConnected);
        resolve(ok);
      };
      const onConnected = () => done(true);
      const timer = setTimeout(() => done(false), timeout);
      this.once('connected', onConnected);
    });
  }

  destroy() {
    this.destroyed = true;
    this.clearRetry();
    this.clearHandshake();
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    if (this.connected) {
      // best effort: remove the presence before the process goes away
      this.send(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: null },
        nonce: makeNonce()
      });
      this.current = null;
    }
    const socket = this.socket;
    this.socket = null;
    this.connected = false;
    this.phase = 'off';
    if (socket) {
      try { socket.end(); } catch (e) { /* ignore */ }
      setTimeout(() => { try { socket.destroy(); } catch (e) { /* ignore */ } }, 150);
    }
    this.emitStatus();
  }

  // ------------------------------------------------------------------ status
  status() {
    return {
      enabled: this.enabled,
      autoConnect: this.autoConnect,
      appId: this.appId,
      phase: this.phase,
      connected: this.connected,
      error: this.error,
      user: this.user ? { name: this.user.username, id: this.user.id } : null,
      startedAt: this.startedAt,
      updates: this.updates,
      retryIn: this.retryTimer ? RETRY_STEPS_MS[Math.min(this.retryIndex - 1, RETRY_STEPS_MS.length - 1)] : 0,
      activity: this.current ? { details: this.current.details, state: this.current.state } : null,
      nextRetryMs: this.retryTimer ? RETRY_STEPS_MS[Math.min(this.retryIndex - 1, RETRY_STEPS_MS.length - 1)] : 0
    };
  }

  emitStatus() {
    this.emit('status', this.status());
  }
}

function makeNonce() {
  return `${Date.now()}${Math.random().toString(16).slice(2, 8)}`;
}

module.exports = { DiscordRPC, moodFor, buildActivity, MOODS, DETAILS, MIN_UPDATE_MS };
