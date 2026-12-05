'use strict';

/**
 * Deterministic reconnect test with a fake Discord RPC server.
 *
 *   node tools/discord-reconnect-test.js
 *
 * Uses pipe index 7 (real Discord usually owns 0) so the user's Discord client
 * is never touched.  The fake server answers READY, records SET_ACTIVITY,
 * then "quits" (closes the pipe) and comes back a few seconds later: the
 * client must drop the presence, keep retrying and reconnect on its own.
 */

const net = require('net');
const { DiscordRPC, buildActivity } = require('../src/discord');

const PIPE = '\\\\.\\pipe\\discord-ipc-7';
const APP_ID = '1578623709843824772';

const received = [];
let server = null;
let sockets = new Set();
let connections = 0;

function frame(op, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

function startServer() {
  server = net.createServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 8) {
        const op = buf.readInt32LE(0);
        const len = buf.readInt32LE(4);
        if (buf.length < 8 + len) return;
        const msg = JSON.parse(buf.subarray(8, 8 + len).toString('utf8'));
        buf = buf.subarray(8 + len);
        if (op === 0) {
          socket.write(frame(1, {
            cmd: 'DISPATCH',
            evt: 'READY',
            data: { v: 1, user: { id: '1', username: 'fake-discord' } }
          }));
        } else if (op === 1 && msg.cmd === 'SET_ACTIVITY') {
          received.push(msg.args.activity ? { ...msg.args.activity } : null);
        }
      }
    });
  });
  server.listen(PIPE);
}

function stopServer() {
  for (const s of sockets) { try { s.destroy(); } catch (e) { /* ignore */ } }
  sockets = new Set();
  if (server) { server.close(); server = null; }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => console.log('[reconnect-test]', s);

(async () => {
  startServer();
  const rpc = new DiscordRPC({ pipeIndex: 7 });
  let disconnects = 0;
  rpc.on('disconnected', () => { disconnects++; });

  rpc.configure({ appId: APP_ID, enabled: true, autoConnect: true });
  const ok1 = await rpc.waitForConnection(6000);
  log(`first connect: ${ok1} (connections=${connections})`);
  if (!ok1) { rpc.destroy(); stopServer(); process.exit(1); }

  rpc.setActivity(buildActivity('idle', { startedAt: rpc.startedAt }), { force: true });
  await wait(300);
  log(`activity sent: ${received.length ? received[received.length - 1].state : 'none'}`);

  // simulate Discord closing
  stopServer();
  await wait(800);
  const dropped = !rpc.connected;
  log(`after close: connected=${rpc.connected} disconnects=${disconnects}`);

  // Discord comes back
  startServer();
  const t0 = Date.now();
  let ok2 = false;
  while (Date.now() - t0 < 12000) {
    if (rpc.connected) { ok2 = true; break; }
    await wait(250);
  }
  log(`reconnected: ${ok2} after ${Math.round((Date.now() - t0) / 1000)}s (connections=${connections})`);

  rpc.destroy();
  await wait(500);
  const cleared = received.length > 0 && received[received.length - 1] === null;
  log(`cleared on destroy: ${cleared}`);
  stopServer();

  const pass = ok1 && dropped && ok2 && cleared && connections >= 2;
  console.log(`RECONNECT TEST: ${pass ? 'PASS' : 'FAIL'}`);
  process.exit(pass ? 0 : 1);
})();
