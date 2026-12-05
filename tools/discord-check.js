'use strict';

/**
 * End-to-end check of the Rich Presence client against the real Discord client.
 *
 *   node tools/discord-check.js [applicationId]
 *
 * Connects over the local IPC pipe, waits for READY, pushes every mood once,
 * waits for an error frame (there should be none), clears the activity and
 * exits.  Exit code 0 = Discord accepted everything.
 */

const { DiscordRPC, buildActivity } = require('../src/discord');

const appId = process.argv[2] || '1578623709843824772';
const rpc = new DiscordRPC();
let errors = [];
let finished = false;

function log(step, data) {
  console.log(`[discord-check] ${step}`, data === undefined ? '' : JSON.stringify(data));
}

function finish(code) {
  if (finished) return;
  finished = true;
  try { rpc.clear(); } catch (e) { /* ignore */ }
  setTimeout(() => {
    rpc.destroy();
    setTimeout(() => process.exit(code), 300);
  }, 400);
}

rpc.on('status', () => { /* quiet */ });
rpc.on('connected', async (user) => {
  log('READY', { user: user && user.username, id: user && user.id });
  const moods = ['idle', 'walk', 'sleep', 'happy', 'dance', 'interaction'];
  for (const mood of moods) {
    rpc.setActivity(buildActivity(mood, { startedAt: rpc.startedAt, showElapsed: true }), { force: true });
    log('activity', rpc.current && rpc.current.state);
    await new Promise((r) => setTimeout(r, 600));
  }
  await new Promise((r) => setTimeout(r, 1200));
  if (errors.length) {
    log('FAIL', errors);
    finish(1);
  } else {
    log('OK', { updates: rpc.updates, connected: rpc.connected });
    finish(0);
  }
});

rpc.on('rpcError', (msg) => { errors.push(msg); log('ERROR', msg); });
rpc.on('disconnected', () => log('disconnected'));

log('connecting', { appId });
rpc.configure({ appId, enabled: true, autoConnect: true });

setTimeout(() => {
  if (finished) return;
  log('TIMEOUT', rpc.status());
  finish(1);
}, 15000);
