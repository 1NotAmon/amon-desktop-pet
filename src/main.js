'use strict';

/**
 * Amon Desktop Pet - main process (v1.1).
 *
 * Responsibilities
 * - owns the transparent pet window and the settings-centre window
 * - turns Desktop Awareness state into "should the pet be visible?" decisions
 * - routes tray commands / settings changes to the renderer
 * - keeps the pet inside the work area of whatever monitor it is on
 */

const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { Worker } = require('worker_threads');

const settingsStore = require('./settings');
const { Awareness } = require('./awareness');
const winapi = require('./winapi');
const { DiscordRPC, moodFor, buildActivity } = require('./discord');

// Software rendering fallback (headless CI, VMs without a usable GPU).
if (process.argv.includes('--software') || process.env.PET_SOFTWARE === '1') {
  app.disableHardwareAcceleration();
}

const ROOT = path.join(__dirname, '..');
const CHAR_DIR = path.join(ROOT, 'assets', 'characters'); // bundled packs (read-only inside the app)
const ICON_PATH = path.join(ROOT, 'assets', 'icons', 'tray.png');
const ICON_PATH_BIG = path.join(ROOT, 'assets', 'icons', 'icon.png');

// Skins imported by the user are written next to the settings file so they
// survive updates (the packaged app directory is read-only / temporary).
function userCharDir() {
  const dir = path.join(app.getPath('userData'), 'characters');
  try { fs.mkdirSync(dir, { recursive: true }); } catch (err) { /* ignore */ }
  return dir;
}

function characterRoots() {
  return [userCharDir(), CHAR_DIR];
}

const BUBBLE_SPACE = 104;   // px reserved above the sprite for speech bubbles
const SIDE_PADDING = 28;    // px of transparent breathing room on both sides
const GROUND_MARGIN = 6;    // px between the pet's feet and the work-area bottom

const ACTIONS = [
  ['wave', '揮手'], ['dance', '跳舞'], ['run', '奔跑'], ['crouch', '蹲下'],
  ['yawn', '打哈欠'], ['lookaround', '四處張望'], ['stretch', '伸懶腰'],
  ['fall', '跌倒'], ['recover', '爬起來'], ['peek', '探頭'],
  ['sitedge', '坐在螢幕邊緣'], ['sleepdeep', '熟睡'], ['sit', '坐下'],
  ['happy', '跳一下'], ['sleep', '打瞌睡'], ['speak', '說點什麼']
];

// Rich Presence assets (keys as uploaded in the Discord developer portal).
const DISCORD_LARGE_IMAGE = 'amon_pet';
const DISCORD_SMALL_IMAGE = 'amon_icon';

const S = {
  win: null,
  settingsWin: null,
  tray: null,
  awareness: null,
  discord: null,
  petState: { clip: 'idle', interacting: false },
  characters: [],
  current: null,
  settings: settingsStore.load(),
  dragging: false,
  dragOffset: { x: 0, y: 0 },
  dragStart: null,
  dragTimer: null,
  ignoringMouse: false,
  lastCursorIgnore: null,
  quitting: false,
  userHidden: false,
  manualPaused: false,
  paused: false,
  hiddenReasons: new Set(),
  peekReturn: null,
  startedAt: Date.now(),
  launching: false
};

// the settings centre plays short UI blips without a prior user gesture
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// ---------------------------------------------------------------------------
// character packs
// ---------------------------------------------------------------------------
function scanCharacters() {
  const seen = new Set();
  const list = [];
  for (const root of characterRoots()) {
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root)) {
      const dir = path.join(root, name);
      const manifestFile = path.join(dir, 'character.json');
      if (!fs.existsSync(manifestFile)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
        if (seen.has(manifest.id)) continue; // user packs win over bundled ones
        manifest.dir = dir;
        seen.add(manifest.id);
        list.push(manifest);
      } catch (err) {
        console.error('bad character pack', dir, err);
      }
    }
  }
  return list.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}

function findCharacter(id) {
  return S.characters.find((c) => c.id === id) || S.characters[0] || null;
}

function windowSizeFor(manifest, scale) {
  const w = Math.round(manifest.cell.w * scale) + SIDE_PADDING * 2;
  const h = Math.round(manifest.cell.h * scale) + BUBBLE_SPACE;
  return { w, h };
}

function displayForPoint(point) {
  return point ? screen.getDisplayNearestPoint(point) : screen.getPrimaryDisplay();
}

function workAreaFor(point) {
  return displayForPoint(point).workArea;
}

function defaultPosition(w, h) {
  const area = workAreaFor();
  return {
    x: Math.round(area.x + area.width - w - 40),
    y: Math.round(area.y + area.height - h - GROUND_MARGIN)
  };
}

function clampToArea(x, y, w, h) {
  const area = workAreaFor({ x: x + Math.round(w / 2), y: y + Math.round(h / 2) });
  return {
    x: Math.min(Math.max(x, area.x - Math.round(w * 0.5)), area.x + area.width - Math.round(w * 0.5)),
    y: Math.min(Math.max(y, area.y - BUBBLE_SPACE), area.y + area.height - h)
  };
}

function repositionToDefault() {
  if (!S.win) return;
  const [w, h] = S.win.getSize();
  const { x, y } = defaultPosition(w, h);
  S.win.setPosition(x, y, false);
  send('pet:reposition', {
    bounds: S.win.getBounds(),
    area: workAreaFor({ x, y }),
    displays: displaysPayload()
  });
}

function displaysPayload() {
  return screen.getAllDisplays().map((d) => ({
    id: d.id,
    label: d.label || `螢幕 ${d.id}`,
    bounds: { ...d.bounds },
    workArea: { ...d.workArea },
    scaleFactor: d.scaleFactor,
    primary: d.id === screen.getPrimaryDisplay().id
  }));
}

// ---------------------------------------------------------------------------
// pet window
// ---------------------------------------------------------------------------
function createWindow() {
  S.current = findCharacter(S.settings.characterId);
  if (!S.current) console.error('No character packs found in', CHAR_DIR);
  const { w, h } = windowSizeFor(S.current, S.settings.scale);
  let { x, y } = S.settings;
  if (x == null || y == null) ({ x, y } = defaultPosition(w, h));
  ({ x, y } = clampToArea(x, y, w, h));

  S.win = new BrowserWindow({
    width: w,
    height: h,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: !!S.settings.focusable,
    alwaysOnTop: S.settings.alwaysOnTop,
    show: false,
    icon: fs.existsSync(ICON_PATH_BIG) ? ICON_PATH_BIG : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  S.win.setAlwaysOnTop(S.settings.alwaysOnTop, 'screen-saver');
  S.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  S.win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  S.win.once('ready-to-show', () => {
    S.win.setOpacity(S.settings.opacity);
    if (!S.hiddenReasons.size) S.win.showInactive();
    S.win.webContents.send('pet:init', payload());
  });

  S.win.on('close', (e) => {
    if (!S.quitting) { e.preventDefault(); hideByUser(); }
  });

  S.win.on('closed', () => { stopCursorWatch(); S.win = null; });

  // keep the click-through state in sync even without mouse-move events
  startCursorWatch();

  S.win.webContents.on('console-message', (e, level, message, line, source) => {
    console.log(`[renderer] ${message} (${source}:${line})`);
  });
  S.win.webContents.on('did-fail-load', (e, code, desc) => {
    console.error('[renderer] load failed', code, desc);
  });
  S.win.webContents.on('did-finish-load', () => {
    if (S.win) S.win.webContents.send('pet:init', payload());
    // the renderer may finish loading while the pet is already hidden
    // (fullscreen game at startup): make sure it starts in the paused state.
    if (S.paused) S.win.webContents.send('pet:pause');
  });

  // dev helper: dump rendered frames (with alpha) for headless verification
  if (process.env.PET_CAPTURE) {
    const delay = Number(process.env.PET_CAPTURE_DELAY || 4000);
    const count = Number(process.env.PET_CAPTURE_N || 1);
    const gap = Number(process.env.PET_CAPTURE_GAP || 2500);
    for (let i = 0; i < count; i++) {
      setTimeout(async () => {
        try {
          if (!S.win || !S.win.isVisible()) return;
          const img = await S.win.capturePage();
          const file = count > 1
            ? process.env.PET_CAPTURE.replace(/\.png$/, `_${i}.png`)
            : process.env.PET_CAPTURE;
          fs.writeFileSync(file, img.toPNG());
          console.log('captured ->', file);
        } catch (e) { console.error('capture failed', e); }
      }, delay + i * gap);
    }
  }
}

function payload() {
  return {
    characters: S.characters.map((c) => ({
      id: c.id,
      name: c.name,
      dir: c.dir,
      cell: c.cell,
      anchor: c.anchor,
      clips: c.clips,
      profile: c.profile,
      palette: c.palette
    })),
    settings: S.settings,
    bounds: S.win ? S.win.getBounds() : null,
    displays: displaysPayload(),
    platform: process.platform,
    dev: process.argv.includes('--dev'),
    version: app.getVersion(),
    awareness: S.awareness ? S.awareness.snapshot() : null
  };
}

function send(channel, ...args) {
  if (S.win && !S.win.isDestroyed()) S.win.webContents.send(channel, ...args);
}

function applyAlwaysOnTop() {
  if (S.win) S.win.setAlwaysOnTop(!!S.settings.alwaysOnTop, 'screen-saver');
}

function applyFocusable() {
  if (!S.win) return;
  try { S.win.setFocusable(!!S.settings.focusable); } catch (e) { /* linux */ }
}

function applyOpacity() {
  if (!S.win) return;
  try { S.win.setOpacity(S.settings.opacity); } catch (e) { /* unsupported */ }
}

function applyLaunchAtLogin() {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  try {
    app.setLoginItemSettings({
      openAtLogin: !!S.settings.launchAtLogin,
      openAsHidden: true,
      args: []
    });
  } catch (e) { console.warn('login item update failed', e.message); }
}

// ---------------------------------------------------------------------------
// visibility policy (driven by the awareness service)
// ---------------------------------------------------------------------------
function computeHiddenReasons() {
  const reasons = new Set();
  const a = S.awareness ? S.awareness.state : null;
  if (!a) return reasons;
  if (S.settings.hideOnFullscreen && a.fullscreen) reasons.add('fullscreen');
  if (S.settings.hideOnLock && a.locked) reasons.add('locked');
  if (S.settings.hideApps.length && a.foreground && S.settings.hideApps.includes(a.foreground.exe)) {
    reasons.add(`app:${a.foreground.exe}`);
  }
  return reasons;
}

function syncVisibility() {
  if (!S.win) return;
  const reasons = computeHiddenReasons();
  S.hiddenReasons = reasons;
  const shouldHide = reasons.size > 0 || S.userHidden;
  const sleeping = S.settings.pauseOnSleep && S.awareness && S.awareness.state.suspended;
  const paused = shouldHide || sleeping || S.manualPaused;

  if (shouldHide || sleeping) {
    if (S.win.isVisible()) {
      S.win.hide();
      console.log('[visibility] hidden', reasons.size ? [...reasons].join(',') : (sleeping ? 'sleep' : 'user'));
    }
  } else {
    if (!S.win.isVisible()) {
      S.win.showInactive();
      console.log('[visibility] shown');
    }
  }
  setPaused(paused);
  updateTrayState();
}

function setPaused(value) {
  if (S.paused === value) return;
  S.paused = value;
  send(value ? 'pet:pause' : 'pet:resume');
}

function hideByUser() {
  S.userHidden = true;
  syncVisibility();
}

function showByUser() {
  S.userHidden = false;
  syncVisibility();
  send('pet:action', 'wake');
}

function toggleVisible() {
  if (!S.win) return;
  if (S.win.isVisible() || S.userHidden) showByUser(); else hideByUser();
}

function togglePaused() {
  S.manualPaused = !S.manualPaused;
  syncVisibility();
  if (!S.manualPaused) send('pet:action', 'wake');
  return S.manualPaused;
}

function runtimeInfo() {
  return {
    visible: !!(S.win && S.win.isVisible()),
    userHidden: S.userHidden,
    paused: S.manualPaused,
    hiddenReasons: [...S.hiddenReasons],
    uptimeMs: Date.now() - S.startedAt,
    clip: S.petState.clip,
    interacting: S.petState.interacting,
    position: S.win && !S.win.isDestroyed() ? S.win.getPosition() : null,
    opacity: S.win && !S.win.isDestroyed() ? S.win.getOpacity() : S.settings.opacity,
    current: S.current ? { id: S.current.id, name: S.current.name } : null,
    version: app.getVersion(),
    discord: discordStatus()
  };
}

// ---------------------------------------------------------------------------
// awareness wiring
// ---------------------------------------------------------------------------
function startAwareness() {
  S.awareness = new Awareness({ selfNames: [] });
  S.awareness.on('change', ({ reasons, state }) => {
    syncVisibility();
    if (S.win && S.win.isVisible()) send('pet:awareness', state);
    if (reasons.includes('displays')) {
      onDisplaysChanged();
    }
  });
  S.awareness.on('displays', () => {
    if (S.win) send('pet:displays', displaysPayload());
    if (S.settingsWin && !S.settingsWin.isDestroyed()) S.settingsWin.webContents.send('settings:awareness', S.awareness.snapshot());
  });
  S.awareness.start();
  console.log('[awareness] started, native probe:', S.awareness.state && require('./winapi').available);
}

function onDisplaysChanged() {
  if (!S.win) return;
  const [x, y] = S.win.getPosition();
  const [w, h] = S.win.getSize();
  const clamped = clampToArea(x, y, w, h);
  if (clamped.x !== x || clamped.y !== y) {
    S.win.setPosition(clamped.x, clamped.y, false);
    console.log('[displays] pet moved back into the work area', clamped);
  }
  send('pet:reposition', {
    bounds: S.win.getBounds(),
    area: workAreaFor({ x: clamped.x + w / 2, y: clamped.y + h / 2 }),
    displays: displaysPayload()
  });
}

// ---------------------------------------------------------------------------
// Discord Rich Presence
// ---------------------------------------------------------------------------
function discordStatus() {
  if (!S.discord) return null;
  return {
    ...S.discord.status(),
    appId: S.settings.discordAppId,
    showElapsed: !!S.settings.discordShowElapsed,
    details: S.settings.discordDetails,
    state: S.settings.discordState,
    largeImage: S.settings.discordLargeImage || DISCORD_LARGE_IMAGE,
    smallImage: S.settings.discordSmallImage,
    pet: { clip: S.petState.clip, mood: moodFor(S.petState.clip, S.petState.interacting) }
  };
}

function broadcastDiscord() {
  if (S.settingsWin && !S.settingsWin.isDestroyed()) {
    S.settingsWin.webContents.send('settings:discord', discordStatus());
  }
}

function pushDiscord({ force = false } = {}) {
  if (!S.discord || !S.discord.enabled) return;
  const mood = moodFor(S.petState.clip, S.petState.interacting);
  const activity = buildActivity(mood, {
    startedAt: S.discord.startedAt,
    showElapsed: S.settings.discordShowElapsed,
    details: S.settings.discordDetails,
    state: S.settings.discordState,
    largeImage: S.settings.discordLargeImage || DISCORD_LARGE_IMAGE,
    smallImage: S.settings.discordSmallImage
  });
  S.discord.setActivity(activity, { force });
}

function startDiscord() {
  S.discord = new DiscordRPC();
  S.discord.on('status', () => broadcastDiscord());
  S.discord.on('connected', () => {
    console.log('[discord] connected');
    pushDiscord({ force: true });
  });
  S.discord.on('disconnected', () => console.log('[discord] disconnected'));
  S.discord.on('rpcError', (msg) => console.warn('[discord] rpc error:', msg));
  applyDiscord();
}

/** Reconfigure the RPC client from settings and connect if appropriate. */
function applyDiscord() {
  if (!S.discord) return;
  const s = S.settings;
  S.discord.configure({
    appId: s.discordAppId,
    enabled: s.discordEnabled,
    autoConnect: s.discordAutoConnect
  });
  if (!s.discordEnabled) return;
  if (S.discord.connected) pushDiscord({ force: true });
  else if (s.discordAutoConnect) S.discord.connect();
  broadcastDiscord();
}

/** Called from the renderer whenever the sprite clip (or interaction) changes. */
function onPetState(state) {
  if (!state) return;
  const clip = String(state.clip || 'idle');
  const interacting = !!state.interacting;
  if (clip === S.petState.clip && interacting === S.petState.interacting) return;
  S.petState = { clip, interacting };
  pushDiscord();
  broadcastDiscord();
}

// ---------------------------------------------------------------------------
// tray
// ---------------------------------------------------------------------------
function trayIcon() {
  if (fs.existsSync(ICON_PATH)) {
    const img = nativeImage.createFromPath(ICON_PATH);
    if (!img.isEmpty()) return img.resize({ width: 20, height: 20 });
  }
  return nativeImage.createEmpty();
}

function toggleItem(label, key, extra = {}) {
  return {
    label,
    type: 'checkbox',
    checked: !!S.settings[key],
    click: (mi) => updateSettings({ [key]: mi.checked }),
    ...extra
  };
}

function buildTray() {
  if (!S.tray) S.tray = new Tray(trayIcon());
  const charItems = S.characters.map((c) => ({
    label: c.name + (c.profile ? `  (${c.profile})` : ''),
    type: 'radio',
    checked: S.current && c.id === S.current.id,
    click: () => switchCharacter(c.id)
  }));
  const displays = displaysPayload();
  const menu = Menu.buildFromTemplate([
    { label: S.win && S.win.isVisible() ? '隱藏桌寵' : '顯示桌寵', click: toggleVisible },
    { type: 'separator' },
    { label: '角色', submenu: charItems },
    {
      label: '大小', submenu: [1, 1.5, 2, 3].map((s) => ({
        label: `${s}x`, type: 'radio', checked: S.settings.scale === s,
        click: () => changeScale(s)
      }))
    },
    { label: '動作', submenu: ACTIONS.map(([id, label]) => ({ label, click: () => send('pet:action', id) })) },
    { type: 'separator' },
    {
      label: '行為', submenu: [
        toggleItem('自主行為', 'autonomous'),
        toggleItem('隨機走動', 'wander'),
        toggleItem('螢幕邊緣互動', 'edgeInteract'),
        toggleItem('跟隨滑鼠', 'followMouse'),
        toggleItem('說話泡泡', 'speech')
      ]
    },
    {
      label: '桌面感知', submenu: [
        toggleItem('全螢幕時自動隱藏', 'hideOnFullscreen'),
        toggleItem('鎖定畫面時隱藏', 'hideOnLock'),
        toggleItem('睡眠時暫停動畫', 'pauseOnSleep'),
        toggleItem('滑鼠閒置偵測', 'idleDetect'),
        {
          label: `閒置動作（${S.settings.idleSeconds} 秒）`,
          submenu: settingsStore.IDLE_ACTIONS.map((a) => ({
            label: { sit: '坐下', yawn: '打哈欠', sleep: '睡覺', sleepdeep: '熟睡' }[a],
            type: 'radio',
            checked: S.settings.idleAction === a,
            click: () => updateSettings({ idleAction: a })
          }))
        },
        { label: '指定程式隱藏清單…', click: openSettingsWindow }
      ]
    },
    {
      label: '移動到螢幕', enabled: displays.length > 1,
      submenu: displays.map((d, i) => ({
        label: `${i + 1}. ${d.label || '螢幕'}${d.primary ? '（主）' : ''}  ${d.bounds.width}×${d.bounds.height} @${Math.round(d.scaleFactor * 100)}%`,
        click: () => moveToDisplay(d.id)
      }))
    },
    { type: 'separator' },
    toggleItem('Discord Rich Presence', 'discordEnabled'),
    { label: '設定中心…', click: openSettingsWindow },
    { label: '永遠置頂', type: 'checkbox', checked: S.settings.alwaysOnTop, click: (mi) => { updateSettings({ alwaysOnTop: mi.checked }); applyAlwaysOnTop(); } },
    { label: '回到桌面底部', click: () => send('pet:action', 'ground') },
    { label: '開啟素材資料夾', click: () => shell.openPath(userCharDir()) },
    { type: 'separator' },
    { label: '離開', click: () => { S.quitting = true; app.quit(); } }
  ]);
  S.tray.setToolTip(`Amon 桌寵：${S.current ? S.current.name : '—'}`);
  S.tray.setContextMenu(menu);
}

function updateTrayState() {
  if (S.tray) S.tray.setToolTip(
    `Amon 桌寵：${S.current ? S.current.name : '—'}${S.hiddenReasons.size ? '（已自動隱藏）' : ''}`
  );
}

function switchCharacter(id) {
  if (!S.current || id === S.current.id) return;
  const pack = findCharacter(id);
  if (!pack) return;
  updateSettings({ characterId: pack.id });
}

function resizeToCurrent() {
  if (!S.win || !S.current) return;
  const [x, y] = S.win.getPosition();
  const oldH = S.win.getSize()[1];
  const { w, h } = windowSizeFor(S.current, S.settings.scale);
  S.win.setBounds({ x, y: y + (oldH - h), width: w, height: h });
}

function changeScale(scale) {
  updateSettings({ scale });
  resizeToCurrent();
  send('pet:layout', { settings: S.settings });
  buildTray();
}

/** Merge a settings patch, persist it and push it everywhere. */
function updateSettings(patch, { rebuild = true } = {}) {
  const before = S.settings;
  S.settings = settingsStore.sanitize({ ...S.settings, ...patch });
  if (S.characters.length && !S.characters.some((c) => c.id === S.settings.characterId)) {
    S.settings.characterId = S.characters[0].id;
  }
  settingsStore.save(S.settings);

  if (patch.alwaysOnTop !== undefined) applyAlwaysOnTop();
  if (patch.focusable !== undefined) applyFocusable();
  if (patch.opacity !== undefined) applyOpacity();
  if (patch.launchAtLogin !== undefined) applyLaunchAtLogin();
  if (patch.characterId !== undefined) {
    const pack = findCharacter(patch.characterId);
    if (pack) {
      const changed = !S.current || pack.id !== S.current.id;
      S.current = pack;
      if (changed) {
        resizeToCurrent();
        send('pet:character', payload());
      }
    }
  }
  if (patch.clickThrough !== undefined && !patch.clickThrough) {
    S.win && S.win.setIgnoreMouseEvents(false);
    S.lastCursorIgnore = null;
  }
  const discordKeys = ['discordEnabled', 'discordAppId', 'discordAutoConnect', 'discordShowElapsed',
    'discordDetails', 'discordState', 'discordLargeImage', 'discordSmallImage'];
  if (discordKeys.some((k) => patch[k] !== undefined)) applyDiscord();
  if (patch.scale !== undefined) {
    resizeToCurrent();
    send('pet:layout', { settings: S.settings });
  }
  send('pet:settings', { settings: S.settings });
  if (S.settingsWin && !S.settingsWin.isDestroyed()) {
    S.settingsWin.webContents.send('settings:changed', S.settings);
  }
  if (rebuild) buildTray();
  syncVisibility();
  return before;
}

// ---------------------------------------------------------------------------
// settings centre window
// ---------------------------------------------------------------------------
function openSettingsWindow() {
  if (S.settingsWin && !S.settingsWin.isDestroyed()) {
    S.settingsWin.show();
    S.settingsWin.focus();
    return;
  }
  S.settingsWin = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    title: 'Amon 桌寵 · 設定中心',
    backgroundColor: '#0b0d10',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0b0d10', symbolColor: '#c9ced6', height: 36 },
    show: false,
    icon: fs.existsSync(ICON_PATH_BIG) ? ICON_PATH_BIG : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload-settings.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  S.settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  S.settingsWin.once('ready-to-show', () => S.settingsWin.show());
  S.settingsWin.on('closed', () => { S.settingsWin = null; });
}

// ---------------------------------------------------------------------------
// dragging
// ---------------------------------------------------------------------------
// How often the cursor position is pushed to the renderer.  A plain
// `mousemove` listener is not enough: Windows does not generate mouse moves
// when the pet walks under a still cursor (or when the window itself moved),
// so the click-through state could stay "ignore" and clicks fell through.
const CURSOR_PUSH_MS = 50;

function pushCursor() {
  if (!S.win || S.win.isDestroyed() || S.paused || !S.win.isVisible()) {
    S.lastCursorPush = '';
    return;
  }
  const p = screen.getCursorScreenPoint();
  const b = S.win.getBounds();
  const x = p.x - b.x;
  const y = p.y - b.y;
  const inside = x >= 0 && y >= 0 && x < b.width && y < b.height;
  const key = `${x},${y},${b.width}x${b.height},${S.dragging ? 1 : 0}`;
  if (key === S.lastCursorPush) return;
  S.lastCursorPush = key;
  send('pet:cursor', {
    x, y,
    screenX: p.x,
    screenY: p.y,
    inside,
    width: b.width,
    height: b.height,
    dragging: S.dragging
  });
}

function startCursorWatch() {
  if (S.cursorTimer) return;
  S.lastCursorPush = '';
  S.cursorTimer = setInterval(pushCursor, CURSOR_PUSH_MS);
}

function stopCursorWatch() {
  clearInterval(S.cursorTimer);
  S.cursorTimer = null;
  S.lastCursorPush = '';
}

function beginDrag() {
  if (!S.win) return;
  const cursor = screen.getCursorScreenPoint();
  const [x, y] = S.win.getPosition();
  S.dragOffset = { x: cursor.x - x, y: cursor.y - y };
  S.dragStart = { x: cursor.x, y: cursor.y };
  S.dragging = true;
  setIgnoreMouse(false);
  clearInterval(S.dragTimer);
  let ticks = 0;
  S.dragTimer = setInterval(() => {
    if (!S.win) return;
    // Safety net: the renderer can miss `mouseup` when the cursor leaves the
    // window for a moment (fast release).  Poll the real button state so a
    // drag can never get stuck.
    if (++ticks > 6 && winapi.leftButtonDown() === false) { endDrag(); return; }
    const p = screen.getCursorScreenPoint();
    S.win.setPosition(p.x - S.dragOffset.x, p.y - S.dragOffset.y, false);
  }, 16);
}

function endDrag() {
  if (!S.dragging) return;
  clearInterval(S.dragTimer);
  S.dragTimer = null;
  S.dragging = false;
  const cursor = screen.getCursorScreenPoint();
  const moved = S.dragStart ? Math.hypot(cursor.x - S.dragStart.x, cursor.y - S.dragStart.y) : 99;
  const [x, y] = S.win.getPosition();
  const [w, h] = S.win.getSize();
  S.settings.x = x;
  S.settings.y = y;
  settingsStore.save(S.settings);
  send('pet:dragEnd', { x, y, w, h, moved, area: workAreaFor({ x, y }), display: displayForPoint({ x, y }).id });
}

function setIgnoreMouse(ignore) {
  if (!S.win) return;
  S.ignoringMouse = ignore;
  S.win.setIgnoreMouseEvents(ignore, { forward: true });
}

// ---------------------------------------------------------------------------
// displays
// ---------------------------------------------------------------------------
function moveToDisplay(id) {
  if (!S.win) return;
  const d = screen.getAllDisplays().find((x) => x.id === id);
  if (!d) return;
  const { w, h } = S.win.getSize();
  const area = d.workArea;
  const x = Math.round(area.x + area.width / 2 - w / 2);
  const y = Math.round(area.y + area.height - h - GROUND_MARGIN);
  S.win.setPosition(x, y, false);
  send('pet:reposition', { bounds: S.win.getBounds(), area, displays: displaysPayload() });
  send('pet:action', 'recover');
}

function nextDisplay(dir) {
  if (!S.win) return null;
  const [x, y] = S.win.getPosition();
  const [w, h] = S.win.getSize();
  const cur = screen.getDisplayNearestPoint({ x: x + Math.round(w / 2), y: y + Math.round(h / 2) });
  const others = screen.getAllDisplays().filter((d) => d.id !== cur.id);
  const cx = cur.bounds.x + cur.bounds.width / 2;
  const pool = others.filter((d) => {
    const dx = d.bounds.x + d.bounds.width / 2 - cx;
    return dir > 0 ? dx > 0 : dx < 0;
  });
  if (!pool.length) return null;
  pool.sort((a, b) => Math.abs(a.bounds.y - cur.bounds.y) - Math.abs(b.bounds.y - cur.bounds.y)
    || Math.abs(a.bounds.x - cur.bounds.x) - Math.abs(b.bounds.x - cur.bounds.x));
  const target = pool[0];
  const area = target.workArea;
  const nx = dir > 0 ? area.x + 6 : area.x + area.width - w - 6;
  S.win.setPosition(Math.round(nx), y, false);
  return { bounds: S.win.getBounds(), area, displays: displaysPayload() };
}

function peek(side, ms = 2600) {
  if (!S.win || S.dragging || S.peekReturn) return false;
  const [x, y] = S.win.getPosition();
  const [w] = S.win.getSize();
  const area = workAreaFor({ x, y });
  const off = Math.round(w * 0.52);
  const targetX = side === 'left' ? area.x - off : area.x + area.width - w + off;
  S.peekReturn = { x, y };
  S.win.setPosition(Math.round(targetX), y, false);
  setTimeout(() => {
    if (!S.peekReturn || !S.win) return;
    const back = { ...S.peekReturn };
    S.win.setPosition(back.x, back.y, false);
    S.peekReturn = null;
    send('pet:reposition', {
      bounds: S.win.getBounds(),
      area: workAreaFor({ x: back.x, y: back.y }),
      displays: displaysPayload()
    });
  }, ms);
  return true;
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
ipcMain.handle('pet:init', () => payload());

ipcMain.handle('pet:asset', (evt, file) => {
  const resolved = path.resolve(String(file));
  const inside = characterRoots().some((root) => {
    const base = path.resolve(root);
    return resolved === base || resolved.startsWith(base + path.sep);
  });
  if (!inside) throw new Error('asset outside character folder');
  const ext = path.extname(resolved).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.jpg' ? 'image/jpeg' : 'application/octet-stream';
  return `data:${mime};base64,${fs.readFileSync(resolved).toString('base64')}`;
});

ipcMain.on('pet:move', (evt, { x, y }) => {
  if (!S.win || S.dragging || S.peekReturn) return;
  S.win.setPosition(Math.round(x), Math.round(y), false);
});

ipcMain.on('pet:resize', (evt, { w, h, keepBottom }) => {
  if (!S.win) return;
  const [x, y] = S.win.getPosition();
  const oldH = S.win.getSize()[1];
  S.win.setBounds({ x, y: keepBottom ? y + (oldH - h) : y, width: w, height: h });
});

ipcMain.handle('pet:cursor', () => screen.getCursorScreenPoint());
ipcMain.handle('pet:workArea', () => workAreaFor());
ipcMain.handle('pet:bounds', () => (S.win ? S.win.getBounds() : null));
ipcMain.handle('pet:displays', () => displaysPayload());
ipcMain.handle('pet:awareness', () => (S.awareness ? S.awareness.snapshot() : null));

ipcMain.handle('pet:nextDisplay', (evt, dir) => nextDisplay(dir));
ipcMain.handle('pet:moveToDisplay', (evt, id) => { moveToDisplay(id); return true; });
ipcMain.handle('pet:peek', (evt, side, ms) => peek(side, ms));
ipcMain.handle('pet:center', () => {
  if (!S.win) return false;
  const [w, h] = S.win.getSize();
  const [x, y] = S.win.getPosition();
  const area = workAreaFor({ x: x + w / 2, y: y + h / 2 });
  S.win.setPosition(
    Math.round(area.x + area.width / 2 - w / 2),
    Math.round(area.y + area.height / 2 - h / 2),
    false
  );
  send('pet:reposition', { bounds: S.win.getBounds(), area, displays: displaysPayload() });
  send('pet:action', 'recover');
  return true;
});

ipcMain.on('pet:dragStart', beginDrag);
ipcMain.on('pet:dragEnd', endDrag);

ipcMain.on('pet:ignoreMouse', (evt, ignore) => {
  if (!S.settings.clickThrough) { setIgnoreMouse(false); return; }
  if (ignore === S.lastCursorIgnore) return;
  S.lastCursorIgnore = ignore;
  setIgnoreMouse(ignore);
});

ipcMain.on('pet:contextMenu', () => {
  if (!S.tray) return;
  S.tray.popUpContextMenu();
});

ipcMain.on('pet:savePosition', (evt, { x, y }) => {
  S.settings.x = Math.round(x);
  S.settings.y = Math.round(y);
  settingsStore.save(S.settings);
});

ipcMain.on('pet:openFolder', () => shell.openPath(userCharDir()));
ipcMain.on('pet:openSettings', openSettingsWindow);
ipcMain.on('pet:quit', () => { S.quitting = true; app.quit(); });
ipcMain.on('pet:state', (evt, state) => onPetState(state));

// settings centre
ipcMain.handle('settings:get', () => ({
  settings: S.settings,
  awareness: S.awareness ? S.awareness.snapshot() : null,
  discord: discordStatus(),
  characters: S.characters.map((c) => ({
    id: c.id, name: c.name, profile: c.profile || null, dir: c.dir,
    cell: c.cell, anchor: c.anchor, clips: c.clips
  })),
  actions: ACTIONS,
  runtime: runtimeInfo(),
  displays: displaysPayload(),
  version: app.getVersion(),
  product: 'Amon Desktop Pet',
  author: 'Amon Studio',
  electron: process.versions.electron,
  node: process.versions.node,
  chrome: process.versions.chrome,
  settingsFile: settingsStore.file()
}));

ipcMain.handle('settings:runtime', () => runtimeInfo());

ipcMain.on('settings:visibility', (evt, visible) => {
  if (visible) showByUser(); else hideByUser();
});

ipcMain.handle('settings:pause', (evt, value) => {
  S.manualPaused = value === undefined ? !S.manualPaused : !!value;
  syncVisibility();
  if (!S.manualPaused) send('pet:action', 'wake');
  return runtimeInfo();
});

ipcMain.on('settings:sfx', (evt, name) => send('pet:sfx', String(name || 'click')));

ipcMain.on('settings:openFolder', (evt, which) => {
  const target = which === 'settings' ? settingsStore.file()
    : which === 'userData' ? app.getPath('userData')
      : userCharDir();
  if (which === 'settings') { shell.showItemInFolder(target); return; }
  shell.openPath(target);
});

ipcMain.handle('settings:export', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog(S.settingsWin, {
    title: '匯出設定',
    defaultPath: path.join(app.getPath('documents'), 'amon-pet-settings.json'),
    filters: [{ name: 'JSON 設定檔', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(filePath, JSON.stringify({
      app: 'Amon Desktop Pet',
      version: app.getVersion(),
      exportedAt: new Date().toISOString(),
      settings: S.settings
    }, null, 2), 'utf8');
    return { ok: true, filePath };
  } catch (e) {
    return { ok: false, message: e.message };
  }
});

ipcMain.handle('settings:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(S.settingsWin, {
    title: '匯入設定',
    properties: ['openFile'],
    filters: [{ name: 'JSON 設定檔', extensions: ['json'] }]
  });
  if (canceled || !filePaths.length) return { ok: false, canceled: true };
  try {
    const raw = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    const body = raw && typeof raw === 'object' && raw.settings ? raw.settings : raw;
    if (!body || typeof body !== 'object') throw new Error('找不到設定內容');
    const patch = { ...body, x: null, y: null };
    // a pack from another machine may not exist here
    if (patch.characterId && !findCharacter(String(patch.characterId))) delete patch.characterId;
    updateSettings(patch);
    settingsStore.save(S.settings, { immediate: true });
    repositionToDefault();
    return { ok: true, settings: S.settings };
  } catch (e) {
    return { ok: false, message: `無法匯入：${e.message}` };
  }
});

ipcMain.handle('characters:reload', () => {
  S.characters = scanCharacters();
  if (!findCharacter(S.settings.characterId)) {
    S.settings.characterId = S.characters[0] ? S.characters[0].id : S.settings.characterId;
    settingsStore.save(S.settings);
  }
  S.current = findCharacter(S.settings.characterId);
  resizeToCurrent();
  send('pet:character', payload());
  buildTray();
  return S.characters.map((c) => ({ id: c.id, name: c.name, profile: c.profile || null, dir: c.dir, cell: c.cell, anchor: c.anchor, clips: c.clips }));
});

/**
 * Build a character pack from a skin file and make it the active character.
 * Runs the renderer in a worker thread so the UI never blocks.
 */
async function importSkinFile(src) {
  const id = `skin_${Date.now().toString(36)}`;
  const name = path.basename(src, path.extname(src)).slice(0, 16) || '我的角色';
  const outDir = path.join(userCharDir(), id);
  const started = Date.now();
  const result = await new Promise((resolve) => {
    let settled = false;
    let last = { done: 0, total: 57 };
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    let worker;
    try {
      worker = new Worker(path.join(__dirname, 'character-builder', 'worker.js'), {
        workerData: { skinPath: src, id, name, outDir, profile: 'chibi', order: 10 }
      });
    } catch (e) {
      finish({ ok: false, message: `無法啟動角色建置：${e.message}` });
      return;
    }
    worker.on('message', (msg) => {
      if (msg.type === 'progress') {
        last = msg;
        if (S.settingsWin && !S.settingsWin.isDestroyed()) {
          S.settingsWin.webContents.send('settings:skin-progress', msg);
        }
      } else if (msg.type === 'done') {
        finish({ ok: true, manifest: msg.manifest });
      } else {
        finish({ ok: false, message: msg.message });
      }
    });
    worker.on('error', (e) => finish({ ok: false, message: `角色建置失敗：${e.message}` }));
    worker.on('exit', (code) => {
      if (code !== 0) finish({ ok: false, message: `角色建置失敗（exit ${code}，${last.done}/${last.total}）` });
    });
  });

  if (!result.ok) {
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    return { ok: false, message: result.message };
  }

  S.characters = scanCharacters();
  const pack = S.characters.find((c) => c.id === id);
  if (!pack) return { ok: false, message: '角色已產生但無法載入，請重試' };
  S.current = pack;
  updateSettings({ characterId: id });
  return {
    ok: true,
    id,
    name: pack.name,
    dir: pack.dir,
    clips: Object.keys(pack.clips || {}).length,
    ms: Date.now() - started,
    characters: S.characters.map((c) => ({
      id: c.id, name: c.name, profile: c.profile || null, clips: Object.keys(c.clips || {}).length
    }))
  };
}

ipcMain.handle('skin:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(S.settingsWin, {
    title: '匯入 Minecraft Skin',
    properties: ['openFile'],
    filters: [{ name: 'Minecraft Skin PNG', extensions: ['png'] }]
  });
  if (canceled || !filePaths.length) return { ok: false, canceled: true };
  return importSkinFile(filePaths[0]);
});

ipcMain.on('settings:update', (evt, patch) => { updateSettings(patch); });

ipcMain.on('settings:preview', (evt, action) => {
  showByUser();
  send('pet:action', action);
});

ipcMain.on('settings:reset', () => {
  const { version, ...defaults } = settingsStore.DEFAULTS;
  updateSettings({ ...defaults, x: null, y: null });
  settingsStore.save(S.settings, { immediate: true });
  repositionToDefault();
});

ipcMain.on('settings:close', () => { if (S.settingsWin) S.settingsWin.close(); });

ipcMain.handle('settings:simulate', (evt, patch) => {
  if (!S.awareness) return null;
  const snap = S.awareness.simulate(patch);
  syncVisibility();
  return snap;
});

ipcMain.handle('settings:discord', async (evt, action) => {
  if (!S.discord) return null;
  if (action === 'reconnect') {
    applyDiscord();
    if (S.settings.discordEnabled) {
      S.discord.disconnect({ clear: false });
      S.discord.connect();
      await S.discord.waitForConnection(8000);
    }
  } else if (action === 'test') {
    if (!S.settings.discordEnabled || !S.settings.discordAppId) {
      return { ...discordStatus(), ok: false, message: 'Rich Presence 已停用，請先開啟開關' };
    }
    applyDiscord();
    if (!S.discord.connected) {
      S.discord.connect();
      await S.discord.waitForConnection(8000);
    }
    if (S.discord.connected) {
      pushDiscord({ force: true });
      return { ...discordStatus(), ok: true, message: '已連線 Discord 並更新活動' };
    }
    return { ...discordStatus(), ok: false, message: S.discord.error || '無法連線到 Discord' };
  } else if (action === 'clear') {
    S.discord.clear();
  }
  broadcastDiscord();
  return discordStatus();
});

// ---------------------------------------------------------------------------
// lifecycle
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (S.win) { showByUser(); send('pet:action', 'wave'); }
  });

  app.whenReady().then(() => {
    S.characters = scanCharacters();
    createWindow();
    startAwareness();
    startDiscord();
    applyLaunchAtLogin();
    buildTray();
    syncVisibility();

    if (process.env.PET_DEMO) {
      const script = (process.env.PET_DEMO_SCRIPT || 'wave|3000,happy|6000,walk|10000,sleep|15000')
        .split(',').map((x) => { const [a, ms] = x.split('|'); return [a, Number(ms)]; });
      script.forEach(([a, ms]) => setTimeout(() => {
        if (a.startsWith('char:')) switchCharacter(a.slice(5));
        else if (a.startsWith('sim:')) {
          const body = JSON.parse(a.slice(4));
          S.awareness.simulate(body);
          syncVisibility();
        } else send('pet:action', a);
      }, ms));
    }

    if (process.env.PET_TEST || process.argv.includes('--test')) {
      require('./testkit').run({
        app, S, send, syncVisibility, updateSettings, peek, nextDisplay, moveToDisplay, onDisplaysChanged,
        importSkinFile, userCharDir, scanCharacters, stopCursorWatch, startCursorWatch
      });
    }

    // dev helper: capture the settings centre for the documentation
    if (process.env.PET_SHOT_SETTINGS) {
      const file = process.env.PET_SHOT_SETTINGS;
      const tab = process.env.PET_SHOT_SETTINGS_TAB || 'overview';
      openSettingsWindow();
      S.settingsWin.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          try {
            if (tab !== 'overview') {
              await S.settingsWin.webContents.executeJavaScript(
                `document.querySelector('[data-tab="${tab}"]').click(); true`
              );
              await new Promise((r) => setTimeout(r, 400));
            }
            if (process.env.PET_SHOT_DEBUG) {
              const info = await S.settingsWin.webContents.executeJavaScript(`JSON.stringify({
                activeNav: document.querySelector('.nav-item.active') && document.querySelector('.nav-item.active').dataset.tab,
                activePage: document.querySelector('.page.active') && document.querySelector('.page.active').dataset.page,
                pages: [...document.querySelectorAll('.page')].map(p => [p.dataset.page, getComputedStyle(p).display]),
                contentScroll: document.getElementById('content').scrollTop,
                contentH: document.getElementById('content').clientHeight,
                errors: window.__errors || []
              })`);
              console.log('shot debug', info);
            }
            const img = await S.settingsWin.capturePage();
            fs.writeFileSync(file, img.toPNG());
            console.log('captured ->', file);
          } catch (e) { console.error('settings capture failed', e); }
          setTimeout(() => { S.quitting = true; app.quit(); }, 300);
        }, 1500);
      });
    }

    // dev helper: drive the settings centre UI and verify the real settings
    if (process.env.PET_UI_TEST) {
      const out = process.env.PET_UI_TEST;
      openSettingsWindow();
      S.settingsWin.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          const results = [];
          const run = async (name, code, verify) => {
            try {
              await S.settingsWin.webContents.executeJavaScript(code);
              await new Promise((r) => setTimeout(r, 350));
              const ok = verify(S.settings);
              results.push({ name, ok });
              console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
            } catch (e) {
              results.push({ name, ok: false, error: e.message });
              console.log('FAIL ', name, e.message);
            }
          };
          try {
            const tabs = ['pet', 'animation', 'interaction', 'behavior', 'awareness',
              'appearance', 'sound', 'discord', 'advanced', 'about', 'overview'];
            for (const t of tabs) {
              await run(`切換頁面 ${t}`,
                `document.querySelector('.nav-item[data-tab="${t}"]').click(); true`,
                () => true);
            }
            await run('切換永遠置頂',
              `document.querySelector('.switch[data-key="alwaysOnTop"]').click(); true`,
              (s) => s.alwaysOnTop === false);
            await run('還原永遠置頂',
              `document.querySelector('.switch[data-key="alwaysOnTop"]').click(); true`,
              (s) => s.alwaysOnTop === true);
            await run('調整縮放',
              `(() => { const el = document.querySelector('[data-key="scale"]'); el.value = '2';
                el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`,
              (s) => s.scale === 2);
            await run('還原縮放',
              `(() => { const el = document.querySelector('[data-key="scale"]'); el.value = '1.5';
                el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`,
              (s) => s.scale === 1.5);
            await run('修改透明度',
              `(() => { const el = document.querySelector('[data-key="opacity"]'); el.value = '0.8';
                el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`,
              (s) => Math.abs(s.opacity - 0.8) < 0.01);
            await run('修改 Discord 文字',
              `(() => { const el = document.querySelector('[data-key="discordDetails"]');
                el.value = 'UI 測試文字'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`,
              (s) => s.discordDetails === 'UI 測試文字');
            await run('修改閒置動作',
              `(() => { const el = document.querySelector('[data-key="idleAction"]');
                el.value = 'yawn'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`,
              (s) => s.idleAction === 'yawn');
            await run('音效試聽按鈕存在',
              `document.querySelector('[data-sfx="click"]').click(); true`, () => true);
            await run('預覽動畫',
              `document.querySelector('[data-preview="wave"]').click(); true`, () => true);
          } catch (e) {
            results.push({ name: 'ui test', ok: false, error: e.message });
          }
          fs.writeFileSync(out, JSON.stringify({ results, settings: S.settings }, null, 2));
          updateSettings({ alwaysOnTop: true, scale: 1.5, opacity: 1, discordDetails: '陪伴你的桌面小夥伴', idleAction: 'sleep' });
          settingsStore.save(S.settings, { immediate: true });
          setTimeout(() => { S.quitting = true; app.quit(); }, 400);
        }, 1200);
      });
    }

    // dev helper: long-running stability probe, PET_SOAK=<seconds>
    if (process.env.PET_SOAK) {
      const total = Number(process.env.PET_SOAK) * 1000;
      const every = Number(process.env.PET_SOAK_EVERY || 30) * 1000;
      const file = process.env.PET_SOAK_OUT || path.join(__dirname, '..', 'test-shots', 'soak.json');
      const actions = ['lookaround', 'happy', 'sit', 'wave', 'yawn', 'walk', 'dance', 'sleep', 'stretch'];
      const samples = [];
      const t0 = Date.now();
      const timer = setInterval(() => {
        const m = app.getAppMetrics();
        const cpu = m.reduce((s, x) => s + (x.cpu.percentCPUUsage || 0), 0);
        const mem = m.reduce((s, x) => s + (x.memory.workingSetSize || 0), 0); // KB
        samples.push({ t: Math.round((Date.now() - t0) / 1000), cpu: +cpu.toFixed(1), memMB: +(mem / 1024).toFixed(1) });
      }, every);
      const poke = setInterval(() => {
        send('pet:action', actions[Math.floor(Math.random() * actions.length)]);
      }, 25000);
      setTimeout(() => {
        clearInterval(timer);
        clearInterval(poke);
        const cpus = samples.map((s) => s.cpu);
        const mems = samples.map((s) => s.memMB);
        const stat = (a) => ({
          min: Math.min(...a),
          max: Math.max(...a),
          avg: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)
        });
        const report = {
          durationSeconds: total / 1000,
          sampleCount: samples.length,
          samples,
          cpu: stat(cpus),
          memMB: stat(mems),
          memGrowthMB: +(mems[mems.length - 1] - mems[0]).toFixed(1)
        };
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, JSON.stringify(report, null, 2));
          console.log('soak report ->', file, JSON.stringify({
            cpu: report.cpu, memMB: report.memMB, memGrowthMB: report.memGrowthMB
          }));
        } catch (err) {
          console.error('soak report failed', err.message);
        }
        S.quitting = true;
        app.quit();
      }, total);
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (S.quitting) app.quit();
  });

  app.on('before-quit', () => {
    S.quitting = true;
    if (S.awareness) S.awareness.stop();
    if (S.discord) S.discord.destroy();
    if (S.win) {
      const [x, y] = S.win.getPosition();
      S.settings.x = x;
      S.settings.y = y;
      settingsStore.save(S.settings, { immediate: true });
    }
  });
}
